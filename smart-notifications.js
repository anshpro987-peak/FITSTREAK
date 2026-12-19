// Local, opt-in reminders. Delivery requires an open, visible FITSTREAK tab.
(() => {
  'use strict';
  const defaults = { workout: false, frequency: 'daily', inactive: false, gap: 3, goal: false, summary: 'off', browser: false };
  function validPreferences(p) {
    return !!p && ['workout', 'inactive', 'goal', 'browser'].every(k => typeof p[k] === 'boolean') &&
      ['daily', 'weekly'].includes(p.frequency) && [3, 7].includes(p.gap) && ['off', 'daily', 'weekly'].includes(p.summary);
  }
  function pendingNotices(p, entries, goal, dates, sent = {}) {
    if (!validPreferences(p)) return [];
    const { today, weekStart, daysAgo } = dates;
    const recent = entries.filter(e => e.date <= today);
    const weekEntries = recent.filter(e => e.date >= daysAgo(6));
    const minutes = weekEntries.reduce((sum, e) => sum + e.duration, 0);
    const activeDays = new Set(weekEntries.map(e => e.date)).size;
    const last = recent.reduce((date, e) => e.date > date ? e.date : date, '');
    const notices = [];
    function add(kind, key, text) { if (sent[kind] !== key) notices.push({ kind, key, text }); }
    if (p.workout) add('workout', p.frequency === 'daily' ? today : weekStart,
      'Movement reminder · Review your plan when it fits your day. Rest is an option too.');
    if (p.inactive && last && last < daysAgo(p.gap - 1)) add('inactivity', last + ':' + p.gap,
      'No movement was recorded in the last ' + p.gap + ' days. You can log an activity whenever you like.');
    if (p.goal && minutes >= goal && goal > 0) add('goal', weekStart,
      'Your rolling weekly goal has been reached in the current activity log.');
    if (p.goal) {
      const days = new Set(recent.map(e => e.date)).size;
      const milestone = recent.length >= 10 ? 2 : days >= 5 ? 1 : 0;
      if (milestone > (Number(sent.milestone) || 0)) add('milestone', String(milestone),
        milestone === 2 ? 'Your log now contains at least ten activities.' : 'Your log includes movement on at least five days.');
    }
    if (p.summary !== 'off') add('summary', p.summary === 'daily' ? today : weekStart,
      p.summary === 'daily' ? 'Daily summary · ' + recent.filter(e => e.date === today).reduce((n, e) => n + e.duration, 0) + ' recorded minutes today.' :
        'Weekly summary · ' + minutes + ' recorded minutes across ' + activeDays + ' active days in the last seven days.');
    return notices;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { defaults, validPreferences, pendingNotices };
  if (typeof window === 'undefined' || !window.fitstreakApp) return;
  const app = window.fitstreakApp, $ = id => document.getElementById(id);
  const prefKey = 'fitstreak.smart-notifications.v1', sentKey = 'fitstreak.smart-delivered.v1';
  let prefs = { ...defaults }, memorySent = {}, hideTimer;
  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  }
  function load() { const stored = read(prefKey, defaults); prefs = validPreferences(stored) ? stored : { ...defaults }; }
  function render() {
    $('smart-workout').checked = prefs.workout; $('smart-frequency').value = prefs.frequency;
    $('smart-inactive').checked = prefs.inactive; $('smart-gap').value = String(prefs.gap);
    $('smart-goal').checked = prefs.goal; $('smart-summary').value = prefs.summary;
    $('smart-browser').textContent = prefs.browser ? 'Disable browser notifications' : 'Enable browser notifications';
    $('smart-browser').disabled = !('Notification' in window);
    $('smart-status').textContent = !('Notification' in window) ? 'Browser notifications are unavailable here. In-app reminders still work.' :
      'Browser permission · ' + Notification.permission + ' · ' + (prefs.browser ? 'enabled' : 'off');
  }
  async function check() {
    if (document.visibilityState !== 'visible') return;
    const deliver = () => {
      load();
      const today = app.today();
      const sent = { ...memorySent, ...read(sentKey, {}) };
      const snapshot = app.snapshot();
      const notices = pendingNotices(prefs, snapshot.entries, snapshot.goal, {
        today, weekStart: app.daysAgo((new Date().getDay() + 6) % 7), daysAgo: app.daysAgo
      }, sent);
      if (!notices.length) return;
      for (const notice of notices) sent[notice.kind] = notice.key;
      memorySent = sent; save(sentKey, sent);
      $('smart-notice').textContent = notices.map(n => n.text).join(' ');
      $('smart-notice').hidden = false;
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => { $('smart-notice').hidden = true; }, 15000);
      if (prefs.browser && 'Notification' in window && Notification.permission === 'granted') {
        try { new Notification('FITSTREAK reminder', { body: 'Open FITSTREAK to review your updates.' }); } catch { /* In-app notice remains available. */ }
      }
    };
    if (navigator.locks?.request) {
      try { await navigator.locks.request(sentKey, deliver); } catch { deliver(); }
    } else deliver();
  }
  $('smart-form').addEventListener('submit', event => {
    event.preventDefault();
    const next = { ...prefs, workout: $('smart-workout').checked, frequency: $('smart-frequency').value,
      inactive: $('smart-inactive').checked, gap: Number($('smart-gap').value), goal: $('smart-goal').checked,
      summary: $('smart-summary').value };
    if (!validPreferences(next) || !save(prefKey, next)) { $('smart-status').textContent = 'Preferences could not be saved.'; return; }
    prefs = next; $('smart-notice').hidden = true; render(); check();
  });
  $('smart-browser').addEventListener('click', async () => {
    if (!('Notification' in window)) return;
    let enabled = false;
    if (!prefs.browser) {
      try { enabled = (await Notification.requestPermission()) === 'granted'; } catch { /* Permission unavailable. */ }
      if (!enabled) { render(); return; }
    }
    const next = { ...prefs, browser: enabled };
    if (!save(prefKey, next)) { $('smart-status').textContent = 'Preferences could not be saved.'; return; }
    prefs = next; render();
  });
  window.addEventListener('storage', event => { if (event.key === prefKey) { load(); render(); } });
  window.addEventListener('fitstreak:updated', check);
  document.addEventListener('visibilitychange', check);
  setInterval(check, 60000);
  load(); render(); check();
})();
