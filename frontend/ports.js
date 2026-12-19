// Presentation-only bridge. No endpoints or session mechanisms are defined here.
(() => {
  'use strict';
  let adapters = {};
  const operations = {
    auth: ['current', 'signIn', 'signUp', 'signOut'], otp: ['verify', 'resend'],
    profile: ['get', 'update'], messaging: ['conversations', 'start', 'messages', 'send']
  };
  function install(next) {
    adapters = {};
    for (const [area, methods] of Object.entries(operations)) {
      if (next?.[area] && methods.every(method => typeof next[area][method] === 'function')) adapters[area] = next[area];
    }
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('fitstreak:frontend-ports'));
  }
  function available(area) { return Boolean(adapters[area]); }
  async function invoke(area, method, ...args) {
    if (!operations[area]?.includes(method) || !available(area)) return { state: 'unavailable' };
    try { return { state: 'ok', value: await adapters[area][method](...args) }; }
    catch { return { state: 'error' }; }
  }
  const ports = { install, available, invoke };
  if (typeof window !== 'undefined') window.fitstreakFrontendPorts = ports;
  if (typeof module !== 'undefined' && module.exports) module.exports = ports;
})();
