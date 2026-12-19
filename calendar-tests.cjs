const test = require('node:test');
const assert = require('node:assert/strict');
const { key, fromKey, monthCells, shiftMonth } = require('./month-calendar.js');

test('local date parsing rejects invalid dates', () => {
  assert.equal(key(fromKey('2028-02-29')), '2028-02-29');
  assert.equal(fromKey('2027-02-29'), null);
  assert.equal(fromKey('2026-13-01'), null);
});
test('month grid contains each day and complete weeks', () => {
  const cells = monthCells(fromKey('2028-02-15'));
  assert.equal(cells.length % 7, 0);
  assert.equal(cells.filter(Boolean).length, 29);
  assert.ok(cells.includes('2028-02-29'));
});
test('month navigation clamps dates and crosses years', () => {
  assert.equal(key(shiftMonth(fromKey('2027-01-31'), 1)), '2027-02-28');
  assert.equal(key(shiftMonth(fromKey('2026-12-31'), 1)), '2027-01-31');
  assert.equal(key(shiftMonth(fromKey('2027-01-01'), -1)), '2026-12-01');
});
