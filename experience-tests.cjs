// Presentation checks with a DOM and Web Audio test double.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
class Node {
  constructor() {
    this.events = {}; this.value = ''; this.textContent = ''; this.checked = false;
    this.classList = { add() {}, remove() {}, toggle() {} };
  }
  addEventListener(name, fn) { this.events[name] = fn; }
  fire(name) { return this.events[name]?.(); }
  querySelectorAll() { return []; }
}
const nodes = new Map(), observers = new Map(), events = {};
const get = id => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
let tones = 0;
class Audio {
  constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
  async resume() {}
  createOscillator() {
    return { frequency: {}, connect() {}, disconnect() {}, start() { tones++; }, stop() {} };
  }
  createGain() {
    return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect() {}, disconnect() {} };
  }
}
class Observer {
  constructor(fn) { this.fn = fn; }
  observe(node) { observers.set(node, this.fn); }
}
const context = vm.createContext({
  document: { getElementById: get, querySelector: () => new Node() },
  window: { AudioContext: Audio, addEventListener: (name, fn) => { events[name] = fn; },
    fitstreakApp: { today: () => '2026-05-10', daysAgo: n => '2026-05-' + String(10 - n).padStart(2, '0'),
      snapshot: () => ({ goal: 100, entries: [{ date: '2026-05-10', type: 'Walking', duration: 25 }] }) } },
  location: { hash: '#dashboard' }, MutationObserver: Observer, Date, Map, Set,
  requestAnimationFrame: fn => fn(), setTimeout() {}
});
vm.runInContext(fs.readFileSync(__dirname + '/experience.js', 'utf8'), context);
(async () => {
  assert.match(get('today-movement').textContent, /25 min/);
  assert.match(get('progress-explanation').textContent, /25 minutes/);
  get('idea-time').value = '20'; get('show-idea').fire('click');
  assert.match(get('idea-result').textContent, /20-minute/);
  get('toast').textContent = 'Activity saved.';
  observers.get(get('toast'))();
  assert.equal(tones, 0);
  get('sound-enabled').checked = true;
  await get('sound-enabled').fire('change');
  assert.equal(tones, 0);
  get('sound-preview').fire('click');
  assert.equal(tones, 1);
  observers.get(get('toast'))();
  assert.equal(tones, 2);
  get('sound-enabled').checked = false;
  await get('sound-enabled').fire('change');
  observers.get(get('toast'))();
  assert.equal(tones, 2);
  console.log('Passed: insights, suggestions and opt-in sound behavior.');
})().catch(error => { console.error(error); process.exitCode = 1; });
