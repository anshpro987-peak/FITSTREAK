'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyCoachTask, calculatedCoachResponse } = require('./server');

const context = {
  today: '2026-12-19', goal: 150,
  entries: [
    { date: '2026-12-19', type: 'Walking', duration: 20 },
    { date: '2026-12-13', type: 'Yoga', duration: 15 },
    { date: '2026-12-12', type: 'Walking', duration: 10 },
    { date: '2026-12-20', type: 'Cycling', duration: 30 },
    { date: '2026-11-30', type: 'Yoga', duration: 40 }
  ]
};

test('natural progress questions route to calculated periods', () => {
  for (const [question, task] of [
    ['How is my week going?', 'week'], ['How is my month?', 'month'],
    ['What did I do this week?', 'week'], ['Explain my goal', 'goal'],
    ['How much should I exercise this week?', 'general']
  ]) assert.equal(classifyCoachTask(question), task);
});

test('summaries use the correct local calendar ranges and recorded breakdown', () => {
  const week = calculatedCoachResponse('week', context).content;
  assert.match(week, /35 minutes across 2 active days and 2 activities/);
  assert.match(week, /Walking: 20 min, Yoga: 15 min/);
  assert.doesNotMatch(week, /Cycling/);
  const month = calculatedCoachResponse('month', context).content;
  assert.match(month, /45 minutes across 3 active days/);
  assert.doesNotMatch(month, /Cycling/);
});

test('empty history and reached goals do not invent progress', () => {
  const empty = { ...context, entries: [] };
  assert.match(calculatedCoachResponse('week', empty).content, /0 minutes across 0 active days/);
  assert.match(calculatedCoachResponse('goal', empty).content, /150 minutes remaining/);
  const reached = { ...context, goal: 20 };
  assert.match(calculatedCoachResponse('goal', reached).content, /0 minutes remaining.*meets/);
});
