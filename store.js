// Changes use separate keys so concurrent tabs never replace one another's writes.
// The original workspace remains the baseline and is never rewritten.
globalThis.createFitstreakStore = function (storage, validEntry, validGoal, locks) {
  const baseKey = 'fitstreak.workspace.v1';
  const prefix = baseKey + '.change.';
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let observedBase;
  let hasObservedBase = false;
  let observedKeys = new Set();
  const validValue = (kind, value) => kind === 'goal' ? validGoal(value) :
    value === null || validEntry(value, '9999-12-31');
  function read() {
    const raw = storage.getItem(baseKey);
    if (hasObservedBase && raw !== observedBase) throw new Error('The baseline changed outside this version.');
    const base = raw === null ? { entries: [], goal: 150 } : JSON.parse(raw);
    if (!base || !Array.isArray(base.entries) || !validGoal(base.goal)) throw new Error('Stored workspace needs recovery.');
    const ids = new Set();
    for (const entry of base.entries) {
      if (!validEntry(entry, '9999-12-31') || ids.has(entry.id)) throw new Error('Stored entries need recovery.');
      ids.add(entry.id);
    }
    const changes = [];
    const keys = new Set();
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      keys.add(key);
      const change = JSON.parse(storage.getItem(key));
      if (!change || key !== prefix + change.id || !Number.isSafeInteger(change.order) || change.order < 1 ||
          !['entry', 'goal', 'dismiss', 'batch'].includes(change.kind)) throw new Error('Saved changes need recovery.');
      if (change.kind === 'batch' && (!Array.isArray(change.entries) ||
          !change.entries.every(entry => validEntry(entry, '9999-12-31')) ||
          new Set(change.entries.map(entry => entry.id)).size !== change.entries.length)) throw new Error('Saved batch needs recovery.');
      if (!['dismiss', 'batch'].includes(change.kind) && (!validValue(change.kind, change.before) ||
          !validValue(change.kind, change.value) ||
          (change.kind === 'entry' && (typeof change.target !== 'string' ||
            (change.before && change.before.id !== change.target) ||
            (change.value && change.value.id !== change.target))))) throw new Error('Saved change is invalid.');
      changes.push(change);
    }
    for (const key of observedKeys) {
      if (!keys.has(key)) throw new Error('A saved change is missing.');
    }
    changes.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    const entries = new Map(base.entries.map(entry => [entry.id, entry]));
    let goal = base.goal;
    let order = 0;
    const conflicts = new Map();
    for (const change of changes) {
      order = Math.max(order, change.order);
      if (change.kind === 'dismiss') { conflicts.delete(change.resolves); continue; }
      if (change.kind === 'batch') {
        change.entries.forEach((entry, index) => {
          const current = entries.get(entry.id);
          if (!current) entries.set(entry.id, entry);
          else if (!equal(current, entry)) {
            const id = change.id + '/' + index;
            conflicts.set(id, { id, kind: 'entry', target: entry.id, before: null, value: entry });
          }
        });
        continue;
      }
      const current = change.kind === 'goal' ? goal : entries.get(change.target) || null;
      if (!equal(current, change.before)) { conflicts.set(change.id, change); continue; }
      if (change.kind === 'goal') goal = change.value;
      else if (change.value === null) entries.delete(change.target);
      else entries.set(change.target, change.value);
      if (change.resolves) conflicts.delete(change.resolves);
    }
    observedBase = raw;
    hasObservedBase = true;
    observedKeys = keys;
    return { state: { entries: [...entries.values()], goal }, conflicts, order };
  }
  function write(request) {
    const latest = read();
    if (request.kind === 'entry' && request.before === null && request.value) {
      const existing = latest.state.entries.find(entry => entry.id === request.target);
      if (existing && equal(existing, request.value)) return { ...latest, conflicted: false };
    }
    const id = globalThis.crypto?.randomUUID?.() ||
      Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2);
    const key = prefix + id;
    if (storage.getItem(key) !== null) throw new Error('Could not allocate a change ID.');
    const change = { ...request, id, order: latest.order + 1 };
    storage.setItem(key, JSON.stringify(change));
    const result = read();
    return { ...result, conflicted: result.conflicts.has(id) };
  }
  async function commit(request) {
    if (locks && typeof locks.request === 'function') {
      let entered = false;
      try {
        return await locks.request(baseKey, () => { entered = true; return write(request); });
      } catch (error) {
        if (entered) throw error;
        // Independent keys also support browsers without usable Web Locks.
      }
    }
    return write(request);
  }
  return { read, commit, baseKey, prefix };
};
