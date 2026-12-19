'use strict';

const readline = require('node:readline');

const tools = [
  'health.read_activity_summary',
  'health.read_steps',
  'health.read_exercise_sessions',
  'calendar.read_schedule'
];

function output(name, args) {
  if (name === 'health.read_activity_summary') {
    return { startDate: args.startDate, endDate: args.endDate, minutes: 95, activeDays: 4, activityCount: 5, source: 'test-mcp' };
  }
  if (name === 'health.read_steps') {
    return { startDate: args.startDate, endDate: args.endDate, steps: 12500, source: 'test-mcp' };
  }
  if (name === 'health.read_exercise_sessions') {
    return {
      source: 'test-mcp',
      sessions: [{ start: '2026-05-10T08:00:00Z', end: '2026-05-10T08:30:00Z', type: 'Walking', durationMinutes: 30 }]
    };
  }
  if (name === 'calendar.read_schedule') {
    return {
      source: 'test-mcp',
      events: [{ start: '2026-05-10T09:00:00Z', end: '2026-05-10T10:00:00Z', title: 'Meeting', busy: true }]
    };
  }
  throw new Error('Unknown tool');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', line => {
  let request;
  try { request = JSON.parse(line); } catch { return; }
  if (request.method === 'initialize') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0', id: request.id,
      result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'test-mcp', version: '1.0.0' } }
    }) + '\n');
    return;
  }
  if (request.method === 'notifications/initialized') return;
  if (request.method === 'tools/list') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0', id: request.id,
      result: { tools: tools.map(name => ({ name, description: name, inputSchema: { type: 'object' } })) }
    }) + '\n');
    return;
  }
  if (request.method === 'tools/call') {
    try {
      const value = output(request.params.name, request.params.arguments || {});
      process.stdout.write(JSON.stringify({
        jsonrpc: '2.0', id: request.id,
        result: { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value }
      }) + '\n');
    } catch {
      process.stdout.write(JSON.stringify({
        jsonrpc: '2.0', id: request.id,
        error: { code: -32602, message: 'Invalid tool request' }
      }) + '\n');
    }
  }
});
