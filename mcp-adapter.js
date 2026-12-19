'use strict';

const { spawn } = require('node:child_process');
const { TOOL_MAP, PERMISSIONS, providerToolSpecs } = require('./mcp-contracts');

function validateSchema(value, schema, path = 'value') {
  if (!schema || typeof schema !== 'object') throw new Error('Invalid schema.');
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must be an object.`);
    const properties = schema.properties || {};
    const required = schema.required || [];
    for (const key of required) if (!Object.hasOwn(value, key)) throw new Error(`${path}.${key} is required.`);
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) if (!Object.hasOwn(properties, key)) throw new Error(`${path}.${key} is not allowed.`);
    }
    for (const [key, childSchema] of Object.entries(properties)) {
      if (Object.hasOwn(value, key)) validateSchema(value[key], childSchema, `${path}.${key}`);
    }
    return;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) throw new Error(`${path} must be an array.`);
    if (schema.maxItems && value.length > schema.maxItems) throw new Error(`${path} exceeds maxItems.`);
    for (let i = 0; i < value.length; i++) validateSchema(value[i], schema.items, `${path}[${i}]`);
    return;
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string') throw new Error(`${path} must be a string.`);
    if (schema.minLength && value.length < schema.minLength) throw new Error(`${path} is too short.`);
    if (schema.maxLength && value.length > schema.maxLength) throw new Error(`${path} is too long.`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) throw new Error(`${path} has an invalid format.`);
    if (schema.enum && !schema.enum.includes(value)) throw new Error(`${path} is not allowed.`);
    return;
  }
  if (schema.type === 'integer') {
    if (!Number.isInteger(value)) throw new Error(`${path} must be an integer.`);
    if (schema.minimum !== undefined && value < schema.minimum) throw new Error(`${path} is below minimum.`);
    if (schema.maximum !== undefined && value > schema.maximum) throw new Error(`${path} is above maximum.`);
    return;
  }
  if (schema.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${path} must be a number.`);
    return;
  }
  if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(`${path} must be a boolean.`);
    return;
  }
  throw new Error(`${path} has an unsupported schema.`);
}

function validateDateRange(args) {
  if (args.startDate > args.endDate) throw new Error('startDate must not be after endDate.');
}

class McpStdioClient {
  constructor({ command, args = [], env = {}, timeoutMs = 10000, maxResponseBytes = 1024 * 1024 }) {
    if (!command || typeof command !== 'string') throw new Error('MCP command is required.');
    if (!Array.isArray(args) || args.some(arg => typeof arg !== 'string')) throw new Error('MCP arguments are invalid.');
    if (!env || typeof env !== 'object' || Array.isArray(env)) throw new Error('MCP environment is invalid.');
    this.command = command;
    this.args = args;
    this.env = env;
    this.timeoutMs = timeoutMs;
    this.maxResponseBytes = maxResponseBytes;
    this.child = null;
    this.buffer = '';
    this.pending = new Map();
    this.nextId = 1;
    this.closed = false;
  }

  async start() {
    if (this.child) return;
    this.closed = false;
    this.child = spawn(this.command, this.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...this.env },
      shell: false,
      windowsHide: true
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', chunk => this.onStdout(chunk));
    this.child.stderr.on('data', () => {});
    this.child.once('error', error => this.failPending(error));
    this.child.once('exit', () => {
      this.closed = true;
      this.failPending(new Error('MCP process exited.'));
    });
  }

  onStdout(chunk) {
    this.buffer += chunk;
    if (Buffer.byteLength(this.buffer) > this.maxResponseBytes) {
      this.failPending(new Error('MCP response exceeded the size limit.'));
      this.close();
      return;
    }
    let newline;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { this.failPending(new Error('MCP returned invalid JSON.')); continue; }
      if (!message || typeof message !== 'object' || !Object.hasOwn(message, 'id')) continue;
      const pending = this.pending.get(message.id);
      if (!pending) continue;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error('MCP request failed.'));
      else pending.resolve(message.result);
    }
  }

  failPending(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  request(method, params = {}) {
    if (!this.child || this.closed) throw new Error('MCP client is not connected.');
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
    if (Buffer.byteLength(payload) > this.maxResponseBytes) throw new Error('MCP request was too large.');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('MCP request timed out.'));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(payload, error => {
        if (error) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(error);
        }
      });
    });
  }

  notify(method, params = {}) {
    if (!this.child || this.closed) throw new Error('MCP client is not connected.');
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  async initialize() {
    const result = await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'fitstreak', version: '1.0.0' }
    });
    if (!result || typeof result !== 'object') throw new Error('MCP initialization failed.');
    this.notify('notifications/initialized', {});
  }

  async listTools() {
    const result = await this.request('tools/list', {});
    if (!result || !Array.isArray(result.tools)) throw new Error('MCP tool list is invalid.');
    return result.tools;
  }

  async callTool(name, args) {
    const result = await this.request('tools/call', { name, arguments: args });
    if (!result || !Array.isArray(result.content)) throw new Error('MCP tool result is invalid.');
    return result;
  }

  close() {
    if (this.child && !this.child.killed) this.child.kill();
    this.child = null;
    this.closed = true;
    this.failPending(new Error('MCP client disconnected.'));
  }
}

class McpToolAdapter {
  constructor(client) {
    this.client = client;
    this.availableTools = new Set();
    this.connected = false;
  }

  async connect() {
    if (this.connected) return;
    await this.client.start();
    await this.client.initialize();
    const tools = await this.client.listTools();
    this.availableTools = new Set(tools.map(tool => tool?.name).filter(name => typeof name === 'string'));
    this.connected = true;
  }

  async callTool(name, args) {
    const spec = TOOL_MAP[name];
    if (!spec) throw new Error('MCP tool is not allow-listed.');
    if (!this.connected) await this.connect();
    if (!this.availableTools.has(spec.externalName)) throw new Error('MCP server does not expose the requested tool.');
    validateSchema(args, spec.inputSchema);
    validateDateRange(args);
    const result = await this.client.callTool(spec.externalName, args);
    const structured = result.structuredContent;
    let output = structured;
    if (!output) {
      const text = result.content.find(item => item?.type === 'text' && typeof item.text === 'string');
      if (!text) throw new Error('MCP tool did not return text or structured output.');
      try { output = JSON.parse(text.text); } catch { throw new Error('MCP tool output was not JSON.'); }
    }
    validateSchema(output, spec.outputSchema);
    return output;
  }

  async disconnect() {
    this.client.close();
    this.connected = false;
    this.availableTools.clear();
  }
}

class IntegrationManager {
  constructor({ command, args, env, timeoutMs, maxResponseBytes }) {
    this.configured = Boolean(command);
    this.permissions = new Set();
    this.adapter = this.configured ?
      new McpToolAdapter(new McpStdioClient({ command, args, env, timeoutMs, maxResponseBytes })) : null;
  }

  async connect() {
    if (!this.adapter) throw new Error('MCP server is not configured.');
    await this.adapter.connect();
  }

  async getToolSpecs() {
    if (!this.adapter || !this.permissions.size) return [];
    await this.connect();
    return providerToolSpecs(this.permissions).filter(spec => {
      const entry = TOOL_MAP[spec.function.name];
      return entry && this.adapter.availableTools.has(entry.externalName);
    });
  }

  async callTool(name, args) {
    const spec = TOOL_MAP[name];
    if (!spec || !this.permissions.has(spec.permission)) throw new Error('Integration permission is not granted.');
    if (!this.adapter) throw new Error('MCP server is not configured.');
    return this.adapter.callTool(name, args);
  }

  grant(permission) {
    if (!Object.values(PERMISSIONS).includes(permission)) throw new Error('Unknown integration permission.');
    this.permissions.add(permission);
  }

  revoke(permission) {
    this.permissions.delete(permission);
  }

  async disconnect() {
    if (this.adapter) await this.adapter.disconnect();
    this.permissions.clear();
  }

  status() {
    return {
      mcp: {
        status: this.configured ? 'configured' : 'not-configured',
        connected: Boolean(this.adapter?.connected),
        permissions: [...this.permissions],
        availableTools: this.adapter ? [...this.adapter.availableTools] : []
      },
      health_connect: {
        status: 'planned',
        permissions: [],
        note: 'Android Health Connect adapter is not implemented.'
      },
      calendar: {
        status: 'planned',
        permissions: [],
        note: 'Calendar adapter is not implemented.'
      },
      manual_tracking: { status: 'available' }
    };
  }
}

module.exports = { McpStdioClient, McpToolAdapter, IntegrationManager, validateSchema };
