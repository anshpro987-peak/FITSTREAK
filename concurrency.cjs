// Deterministic two-tab storage interleavings. Run with node concurrency.cjs.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(__dirname + '/store.js', 'utf8');
const baseKey = 'fitstreak.workspace.v1';
function environment(locks) {
  const data = new Map();
  let beforeWrite = null;
  const storage = {
    get length() { return data.size; },
    key: i => [...data.keys()][i] ?? null,
    getItem: key => data.get(key) ?? null,
    setItem(key, value) {
      const hook = beforeWrite;
      beforeWrite = null;
      if (hook) hook();
      data.set(key, value);
    }
  };
  const validEntry = e => !!e && typeof e.id === 'string' && typeof e.date === 'string' &&
    typeof e.type === 'string' && Number.isInteger(e.duration) && e.duration > 0 &&
    Number.isInteger(e.energy) && e.energy >= 1 && e.energy <= 5;
  const validGoal = n => Number.isInteger(n) && n > 0 && n <= 10080;
  function tab() {
    const context = vm.createContext({ Math, Date });
    vm.runInContext(source, context);
    return context.createFitstreakStore(storage, validEntry, validGoal, locks);
  }
  return { data, storage, tab, interleave: fn => { beforeWrite = fn; } };
}
const activity = (id, duration = 20) => ({ id, date: '2026-01-01', type: 'Walking', duration, energy: 3, createdAt: 123 });
const add = value => ({ kind: 'entry', target: value.id, before: null, value });
const edit = (before, value) => ({ kind: 'entry', target: before.id, before, value });
function queueLocks() {
  let tail = Promise.resolve();
  return { request(_name, fn) {
    const result = tail.then(fn);
    tail = result.catch(() => {});
    return result;
  } };
}
(async () => {
  for (const locks of [undefined, queueLocks()]) {
    const env = environment(locks);
    const a = env.tab(), b = env.tab();
    const first = activity('a'), second = activity('b');
    await Promise.all([a.commit(add(first)), b.commit(add(second))]);
    assert.equal(a.read().state.entries.length, 2);
    const count = env.data.size;
    await b.commit(add(first));
    assert.equal(env.data.size, count);
    const left = { ...first, duration: 30 }, right = { ...first, duration: 40 };
    await Promise.all([a.commit(edit(first, left)), b.commit(edit(first, right))]);
    assert.equal(a.read().conflicts.size, 1);
    assert.equal(a.read().state.entries.find(e => e.id === 'a').createdAt, 123);
    await Promise.all([
      a.commit({ kind: 'goal', before: 150, value: 200 }),
      b.commit({ kind: 'goal', before: 150, value: 250 })
    ]);
    assert.equal(b.read().conflicts.size, 2);
    const conflict = [...a.read().conflicts.values()].find(c => c.kind === 'entry');
    const current = a.read().state.entries.find(e => e.id === 'a');
    await a.commit({ ...edit(current, conflict.value), resolves: conflict.id });
    assert.equal(b.read().conflicts.size, 1);
  }
  // Force a second tab to write between the first tab's read and setItem.
  const env = environment();
  const a = env.tab(), b = env.tab();
  let nested;
  env.interleave(() => { nested = b.commit(add(activity('b'))); });
  await a.commit(add(activity('a')));
  await nested;
  assert.equal(a.read().state.entries.length, 2);
  const original = activity('a');
  env.interleave(() => { nested = b.commit(edit(original, activity('a', 40))); });
  await a.commit(edit(original, activity('a', 30)));
  await nested;
  assert.equal(b.read().conflicts.size, 1);
  await a.commit({ kind: 'batch', entries: [activity('batch-a'), activity('batch-b')] });
  assert.equal(b.read().state.entries.length, 4);
  await b.commit({ kind: 'batch', entries: [activity('a', 90)] });
  assert.equal(a.read().conflicts.size, 2);
  const batchConflict = [...a.read().conflicts.values()].find(c => c.value.duration === 90);
  const currentA = a.read().state.entries.find(e => e.id === 'a');
  await a.commit({ ...edit(currentA, batchConflict.value), resolves: batchConflict.id });
  assert.equal(b.read().conflicts.size, 1);
  const count = env.data.size;
  const setter = env.storage.setItem;
  env.storage.setItem = () => { throw new Error('Storage full'); };
  await assert.rejects(a.commit(add(activity('c'))));
  assert.equal(env.data.size, count);
  env.storage.setItem = setter;
  env.data.set(baseKey, '{broken');
  await assert.rejects(a.commit(add(activity('d'))));
  assert.equal(env.data.get(baseKey), '{broken');
  assert.equal(env.data.size, count + 1);
  console.log('Passed: two-tab additions, edits, goals, conflict resolution, forced interleaving, write failure and malformed storage.');
})().catch(error => { console.error(error); process.exitCode = 1; });
