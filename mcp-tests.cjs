'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { IntegrationManager } = require('./mcp-adapter');
const { PERMISSIONS } = require('./mcp-contracts');

async function main() {
  const manager = new IntegrationManager({
    command: process.execPath,
    args: [path.join(__dirname, 'test-mcp-server.cjs')],
    env: {},
    timeoutMs: 2000,
    maxResponseBytes: 1024 * 1024
  });

  assert.equal(manager.status().mcp.status, 'configured');
  assert.equal(manager.status().mcp.connected, false);

  manager.grant(PERMISSIONS.HEALTH_ACTIVITY_SUMMARY);
  manager.grant(PERMISSIONS.HEALTH_STEPS);
  const specs = await manager.getToolSpecs();
  assert.equal(specs.some(spec => spec.function.name === 'mcp_health_activity_summary'), true);
  assert.equal(specs.some(spec => spec.function.name === 'mcp_health_steps'), true);
  assert.equal(manager.status().mcp.connected, true);

  const summary = await manager.callTool('mcp_health_activity_summary', {
    startDate: '2026-05-04',
    endDate: '2026-05-10'
  });
  assert.equal(summary.minutes, 95);
  assert.equal(summary.source, 'test-mcp');

  const steps = await manager.callTool('mcp_health_steps', {
    startDate: '2026-05-04',
    endDate: '2026-05-10'
  });
  assert.equal(steps.steps, 12500);

  await assert.rejects(manager.callTool('mcp_health_activity_summary', {
    startDate: '2026-05-10',
    endDate: '2026-05-04'
  }), /startDate/);

  manager.revoke(PERMISSIONS.HEALTH_STEPS);
  await assert.rejects(manager.callTool('mcp_health_steps', {
    startDate: '2026-05-04',
    endDate: '2026-05-10'
  }), /permission/);

  await manager.disconnect();
  assert.equal(manager.status().mcp.connected, false);
  assert.deepEqual(manager.status().mcp.permissions, []);
  assert.equal(manager.status().health_connect.status, 'planned');
  assert.equal(manager.status().calendar.status, 'planned');

  console.log('Passed: MCP stdio handshake, tool discovery, output validation, permissions, revoke and disconnect.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
