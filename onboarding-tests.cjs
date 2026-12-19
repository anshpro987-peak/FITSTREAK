const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(__dirname + '/onboarding.js', 'utf8');

function setup(initial = { entries: [], goal: 150 }, saved = false, canSave = true) {
  const elements = new Map(), storage = new Map(saved ? [['fitstreak.welcome.v1', 'seen']] : []);
  const state = structuredClone(initial);
  class Element {
    constructor() {
      this.listeners = {}; this.attributes = {}; this.open = false; this.value = '';
      this.classList = { toggle() {} };
    }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    setAttribute(name, value) { this.attributes[name] = value; }
    removeAttribute(name) { delete this.attributes[name]; }
    querySelectorAll() { return [new Element(), new Element()]; }
    showModal() { this.open = true; }
    close() { this.open = false; }
    focus() {}
    checkValidity() { return Number(this.value) >= 1 && Number(this.value) <= 10080; }
    async click() { await this.listeners.click?.({ preventDefault() {} }); }
  }
  const get = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const app = {
    snapshot: () => structuredClone(state),
    async setGoal(value, before) {
      if (!canSave || before !== state.goal) return false;
      state.goal = value;
      return true;
    }
  };
  vm.runInNewContext(source, {
    window: { fitstreakApp: app }, document: { getElementById: get },
    location: { hash: '' }, localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) }
  });
  return { get, state, storage };
}

test('new workspace opens the guide; skipping remembers it', async () => {
  const { get, storage } = setup();
  assert.equal(get('welcome-dialog').open, true);
  await get('welcome-back').click();
  assert.equal(get('welcome-dialog').open, false);
  assert.equal(storage.get('fitstreak.welcome.v1'), 'seen');
});
test('existing workspaces and previously seen guides are not interrupted', () => {
  assert.equal(setup({ entries: [{}], goal: 150 }).get('welcome-dialog').open, false);
  assert.equal(setup({ entries: [], goal: 200 }).get('welcome-dialog').open, false);
  assert.equal(setup(undefined, true).get('welcome-dialog').open, false);
});
test('guide validates and saves a chosen goal', async () => {
  const { get, state } = setup();
  await get('welcome-next').click();
  get('welcome-minutes').value = '0';
  await get('welcome-next').click();
  assert.equal(get('welcome-dialog').open, true);
  assert.match(get('welcome-error').textContent, /whole number/);
  get('welcome-minutes').value = '120';
  await get('welcome-next').click();
  assert.equal(state.goal, 120);
  assert.equal(get('welcome-dialog').open, false);
});
test('failed saves leave the guide open and do not claim completion', async () => {
  const { get, state, storage } = setup(undefined, false, false);
  await get('welcome-next').click();
  get('welcome-minutes').value = '120';
  await get('welcome-next').click();
  assert.equal(state.goal, 150);
  assert.equal(get('welcome-dialog').open, true);
  assert.equal(storage.has('fitstreak.welcome.v1'), false);
  assert.match(get('welcome-error').textContent, /could not be confirmed/);
});
