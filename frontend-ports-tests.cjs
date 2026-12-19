const test = require('node:test');
const assert = require('node:assert/strict');
const ports = require('./frontend/ports');

test('unconnected areas remain unavailable', async () => {
  ports.install({});
  for (const area of ['auth', 'otp', 'profile', 'messaging']) assert.equal(ports.available(area), false);
  assert.deepEqual(await ports.invoke('auth', 'signIn', { email: 'fiction@example.test' }), { state: 'unavailable' });
});
test('only complete adapters are exposed and errors remain visible', async () => {
  ports.install({ profile: { get: async () => ({ id: 'a', displayName: 'Example' }), update: async () => { throw Error(); } }, auth: {} });
  assert.equal(ports.available('auth'), false);
  assert.deepEqual(await ports.invoke('profile', 'get'), { state: 'ok', value: { id: 'a', displayName: 'Example' } });
  assert.deepEqual(await ports.invoke('profile', 'update', { displayName: 'Example' }), { state: 'error' });
  assert.deepEqual(await ports.invoke('profile', 'unknown'), { state: 'unavailable' });
  ports.install({});
});
