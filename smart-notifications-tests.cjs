const test = require('node:test');
const assert = require('node:assert/strict');
const { defaults, validPreferences, pendingNotices } = require('./smart-notifications');
const dates = {
  today: '2026-12-19', weekStart: '2026-12-14',
  daysAgo: n => new Date(Date.UTC(2026, 11, 19 - n)).toISOString().slice(0, 10)
};
const entries = [{ date: '2026-12-19', duration: 25 }, { date: '2026-12-16', duration: 15 },
  { date: '2026-12-20', duration: 500 }];
test('notifications default off and reject invalid preferences', () => {
  assert.equal(validPreferences(defaults), true);
  assert.equal(validPreferences({ ...defaults, gap: -1 }), false);
  assert.deepEqual(pendingNotices(defaults, entries, 30, dates), []);
});
test('summaries and goals use recorded local dates and ignore future entries', () => {
  const notices = pendingNotices({ ...defaults, goal: true, summary: 'weekly' }, entries, 40, dates);
  assert.match(notices.find(n => n.kind === 'goal').text, /goal has been reached/);
  assert.match(notices.find(n => n.kind === 'summary').text, /40 recorded minutes across 2 active days/);
  const sent = Object.fromEntries(notices.map(n => [n.kind, n.key]));
  assert.deepEqual(pendingNotices({ ...defaults, goal: true, summary: 'weekly' }, entries, 40, dates, sent), []);
});
test('inactivity requires a prior record and a full gap', () => {
  const p = { ...defaults, inactive: true, gap: 3 };
  assert.equal(pendingNotices(p, [], 150, dates).length, 0);
  assert.equal(pendingNotices(p, [{ date: '2026-12-17', duration: 10 }], 150, dates).length, 0);
  const notices = pendingNotices(p, [{ date: '2026-12-16', duration: 10 }], 150, dates);
  assert.equal(notices[0].kind, 'inactivity');
  assert.equal(pendingNotices(p, [{ date: '2026-12-16', duration: 10 }], 150, dates, { inactivity: notices[0].key }).length, 0);
});
test('reminders and milestones are bounded and deduplicated', () => {
  const p = { ...defaults, workout: true, frequency: 'weekly', goal: true, summary: 'daily' };
  const many = Array.from({ length: 10 }, (_, i) => ({ date: dates.daysAgo(i), duration: 5 }));
  const notices = pendingNotices(p, many, 150, dates);
  assert.equal(notices.find(n => n.kind === 'workout').key, dates.weekStart);
  assert.equal(notices.find(n => n.kind === 'milestone').key, '2');
  assert.match(notices.find(n => n.kind === 'summary').text, /5 recorded minutes today/);
});
