'use strict';

const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { IntegrationManager } = require('./mcp-adapter');
const { PERMISSIONS } = require('./mcp-contracts');
const { createSupabaseBackend, BackendError, createTurnstileVerifier } = require('./backend-api');
const { miniMindResponse, miniMindHealth } = require('./minimind-adapter');
const { startManagedMiniMind } = require('./managed-minimind');

const ROOT = __dirname;
const TYPES = new Set(['Walking', 'Running', 'Cycling', 'Strength', 'Yoga', 'Swimming', 'Other']);
const MAX_BODY_BYTES = 100 * 1024;
const MAX_MESSAGES = 20;
const MAX_CONTEXT_ENTRIES = 5000;
const MAX_REQUESTS_PER_MINUTE = 30;
const MAX_PROVIDER_RESPONSE_BYTES = 1024 * 1024;
const MAX_MODEL_CONTENT_LENGTH = 5000;

const TOOL_SPECS = [
  {
    type: 'function',
    function: {
      name: 'get_weekly_summary',
      description: 'Calculate the rolling seven-calendar-day activity summary from the supplied FITSTREAK context.',
      parameters: { type: 'object', properties: {}, additionalProperties: false }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_monthly_summary',
      description: 'Calculate the current calendar-month activity summary from the supplied FITSTREAK context.',
      parameters: { type: 'object', properties: {}, additionalProperties: false }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_goal_status',
      description: 'Calculate progress toward the user weekly goal.',
      parameters: { type: 'object', properties: {}, additionalProperties: false }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_consistency',
      description: 'Calculate active-day and consecutive-recorded-day patterns.',
      parameters: { type: 'object', properties: {}, additionalProperties: false }
    }
  },
  {
    type: 'function',
    function: {
      name: 'propose_activity_log',
      description: 'Validate a proposed activity draft. This tool never saves activity data.',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          type: { type: 'string', enum: [...TYPES] },
          duration: { type: 'integer', minimum: 1, maximum: 1440 },
          energy: { type: 'integer', minimum: 1, maximum: 5 }
        },
        required: ['date', 'type', 'duration', 'energy'],
        additionalProperties: false
      }
    }
  }
];

function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

function shiftDate(dateKey, offset) {
  const date = parseDate(dateKey);
  if (!date) return null;
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function validateContext(context) {
  if (!context || typeof context !== 'object') throw new Error('A valid activity context is required.');
  if (!parseDate(context.today)) throw new Error('Context today must be a valid YYYY-MM-DD date.');
  if (!Number.isInteger(context.goal) || context.goal < 1 || context.goal > 10080) throw new Error('Context goal is invalid.');
  if (!Array.isArray(context.entries) || context.entries.length > MAX_CONTEXT_ENTRIES) throw new Error('Context entries are invalid.');
  const ids = new Set();
  for (const entry of context.entries) {
    if (!entry || typeof entry.id !== 'string' || !entry.id || entry.id.length > 128 || ids.has(entry.id) ||
        !parseDate(entry.date) || entry.date > context.today || !TYPES.has(entry.type) ||
        !Number.isInteger(entry.duration) || entry.duration < 1 || entry.duration > 1440 ||
        !Number.isInteger(entry.energy) || entry.energy < 1 || entry.energy > 5) {
      throw new Error('Context contains an invalid activity.');
    }
    ids.add(entry.id);
  }
  return {
    today: context.today,
    goal: context.goal,
    entries: context.entries.map(({ id, date, type, duration, energy }) => ({ id, date, type, duration, energy }))
  };
}

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    throw new Error('Messages must contain 1–20 items.');
  }
  return messages.map(message => {
    if (!message || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string') {
      throw new Error('Only user and assistant text messages are accepted.');
    }
    const content = message.content.trim();
    if (!content || content.length > 500) throw new Error('Message content must be 1–500 characters.');
    return { role: message.role, content };
  });
}

function summary(entries) {
  const mix = new Map();
  let minutes = 0;
  for (const entry of entries) {
    minutes += entry.duration;
    mix.set(entry.type, (mix.get(entry.type) || 0) + entry.duration);
  }
  return {
    count: entries.length,
    minutes,
    activeDays: new Set(entries.map(entry => entry.date)).size,
    mix: Object.fromEntries([...mix].sort((a, b) => b[1] - a[1]))
  };
}

function weeklySummary(context) {
  const start = shiftDate(context.today, -6);
  return summary(context.entries.filter(entry => entry.date >= start && entry.date <= context.today));
}

function monthlySummary(context) {
  const prefix = context.today.slice(0, 7);
  return summary(context.entries.filter(entry => entry.date.slice(0, 7) === prefix && entry.date <= context.today));
}

function consistency(context) {
  const dates = new Set(context.entries.map(entry => entry.date));
  let offset = dates.has(context.today) ? 0 : 1;
  let consecutive = 0;
  while (dates.has(shiftDate(context.today, -offset))) {
    consecutive++;
    offset++;
  }
  const weekly = weeklySummary(context);
  return { consecutiveRecordedDays: consecutive, weeklyActiveDays: weekly.activeDays, totalActivities: context.entries.length };
}

function executeTool(name, args, context) {
  const hasNoArguments = args && typeof args === 'object' && !Array.isArray(args) && Object.keys(args).length === 0;
  if (name === 'get_weekly_summary' && hasNoArguments) return weeklySummary(context);
  if (name === 'get_monthly_summary' && hasNoArguments) return monthlySummary(context);
  if (name === 'get_goal_status') {
    if (!hasNoArguments) throw new Error('Goal status arguments are invalid.');
    const week = weeklySummary(context);
    return { goal: context.goal, recordedMinutes: week.minutes, remainingMinutes: Math.max(0, context.goal - week.minutes), reached: week.minutes >= context.goal };
  }
  if (name === 'get_consistency' && hasNoArguments) return consistency(context);
  if (name === 'propose_activity_log') {
    const keys = args && typeof args === 'object' ? Object.keys(args).sort() : [];
    if (keys.join(',') !== 'date,duration,energy,type' ||
        !parseDate(args.date) || args.date > context.today || !TYPES.has(args.type) ||
        !Number.isInteger(args.duration) || args.duration < 1 || args.duration > 1440 ||
        !Number.isInteger(args.energy) || args.energy < 1 || args.energy > 5) {
      throw new Error('Activity proposal is invalid.');
    }
    return {
      draft: { date: args.date, type: args.type, duration: args.duration, energy: args.energy },
      confirmationRequired: true,
      saved: false
    };
  }
  throw new Error('Unsupported tool.');
}

// Route explicit factual requests to the same calculations used by the dashboard.
function classifyCoachTask(text) {
  const q = text.trim().toLowerCase();
  if (/^(hi|hello|hey)[!. ]*$/.test(q)) return 'greeting';
  if (/\bprogressive overload\b/.test(q)) return 'progressive-overload';
  if (/\b(habit|routine)\b/.test(q) && /\b(help|build|consistent|consistency|start)\b/.test(q)) return 'habit';
  if (/\b(goal|target)\b/.test(q) && /\b(remain|remaining|left|progress|reached|explain|status|close)\b/.test(q)) return 'goal';
  const asksForSummary = /\b(summarize|summary|summaries|totals|review|progress|how (?:is|was|am)|how (?:much|many) (?:did|have)|what (?:did|have)|breakdown|overview)\b/.test(q);
  if (asksForSummary && /\b(week|weekly|seven days|7 days)\b/.test(q)) return 'week';
  if (asksForSummary && /\b(month|monthly)\b/.test(q)) return 'month';
  return 'general';
}

function calculatedCoachResponse(task, context) {
  let content;
  if (task === 'week' || task === 'month') {
    const s = task === 'week' ? weeklySummary(context) : monthlySummary(context);
    const period = task === 'week' ? 'the last seven days' : 'this calendar month';
    content = `In ${period}, you recorded ${s.minutes} minutes across ${s.activeDays} active ${s.activeDays === 1 ? 'day' : 'days'} and ${s.count} ${s.count === 1 ? 'activity' : 'activities'}.`;
    const breakdown = Object.entries(s.mix).map(([type, minutes]) => `${type}: ${minutes} min`).join(', ');
    if (breakdown) content += ` Activity breakdown: ${breakdown}.`;
  } else if (task === 'goal') {
    const g = executeTool('get_goal_status', {}, context);
    content = `Your weekly goal is ${g.goal} minutes. You have recorded ${g.recordedMinutes} minutes, with ${g.remainingMinutes} minutes remaining.`;
    if (g.reached) content += ' Your recorded total meets your current goal.';
  } else return null;
  return { content, draft: null, mode: 'calculated', model: 'FITSTREAK activity totals' };
}

function parseActivityDraft(text, context) {
  const match = text.match(/\blog(?:ging)?\s+(walking|running|cycling|strength|yoga|swimming|other)\s+(\d+)\s*(?:minutes?|mins?)\s+(today|yesterday|\d{4}-\d{2}-\d{2})\s+energy\s*([1-5])\b/i);
  if (!match) return null;
  const type = match[1][0].toUpperCase() + match[1].slice(1).toLowerCase();
  const date = match[3].toLowerCase() === 'today' ? context.today
    : match[3].toLowerCase() === 'yesterday' ? shiftDate(context.today, -1) : match[3];
  return executeTool('propose_activity_log', {
    date, type, duration: Number(match[2]), energy: Number(match[4])
  }, context).draft;
}

function demoResponse(messages, context, integrationManager) {
  const text = messages.at(-1).content;
  const week = weeklySummary(context);
  const month = monthlySummary(context);
  const goal = executeTool('get_goal_status', {}, context);
  const consistencyData = consistency(context);
  let content;
  let draft = null;

  const status = integrationManager.status();
  const healthRequest = /health|steps|exercise|workout/i.test(text);
  const calendarRequest = /calendar|schedule/i.test(text);
  if (healthRequest || calendarRequest) {
    const configured = status.mcp.status === 'configured';
    const permissions = status.mcp.permissions;
    if (!configured) {
      return {
        content: 'Development demo: external health or calendar data is unavailable because no MCP server is configured. Manual FITSTREAK tracking remains available.',
        draft: null,
        mode: 'development-demo',
        model: 'deterministic-development-demo'
      };
    }
    if (!permissions.length) {
      return {
        content: 'Development demo: external health or calendar data requires explicit user permission. No external data was read.',
        draft: null,
        mode: 'development-demo',
        model: 'deterministic-development-demo'
      };
    }
    return {
      content: 'Development demo cannot execute external MCP tools. Configure provider mode to use an authorized MCP integration.',
      draft: null,
      mode: 'development-demo',
      model: 'deterministic-development-demo'
    };
  }

  const proposed = parseActivityDraft(text, context);
  if (proposed) {
    draft = proposed;
    content = `Development demo prepared a draft for ${draft.type}, ${draft.date}, ${draft.duration} minutes, energy ${draft.energy}. Nothing has been saved. Review and confirm in the activity form.`;
  } else if (/month|monthly/i.test(text)) {
    content = `Development demo: this calendar month has ${month.minutes} recorded minutes across ${month.activeDays} active days and ${month.count} activities.`;
  } else if (/goal|target/i.test(text)) {
    content = `Development demo: your weekly goal is ${goal.goal} minutes. You have recorded ${goal.recordedMinutes} minutes, with ${goal.remainingMinutes} minutes remaining.`;
  } else if (/consistent|pattern|streak|consecutive/i.test(text)) {
    content = `Development demo: you have ${consistencyData.consecutiveRecordedDays} consecutive recorded day(s), and ${consistencyData.weeklyActiveDays} active day(s) in the last seven days.`;
  } else if (/plan|suggest|ideas?/i.test(text)) {
    content = 'Development demo: choose one comfortable activity you enjoy, such as a short walk or gentle stretch. Plan it for a specific date and adjust it freely. Rest is also a valid choice.';
  } else {
    content = `Development demo: over the last seven days you recorded ${week.minutes} minutes on ${week.activeDays} active days across ${week.count} activities. Ask about your month, goal, consistency, planning, or log an activity for review.`;
  }
  return { content, draft, mode: 'development-demo', model: 'deterministic-development-demo' };
}

async function providerResponse(messages, context, config, integrationManager) {
  const system = {
    role: 'system',
    content: 'You are FITSTREAK’s fitness companion. Use tools for all statistics. Never invent data or claim a save occurred. Be practical, non-medical, and avoid body comparisons, calorie pressure, and excessive exercise encouragement. Activity writes require explicit user confirmation in the FITSTREAK UI.'
  };
  let providerMessages = [system, ...messages];
  let toolRound = 0;
  let response;
  let draft = null;
  let externalToolSpecs = [];
  try {
    externalToolSpecs = await integrationManager.getToolSpecs();
  } catch {
    externalToolSpecs = [];
  }

  while (toolRound < 3) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
    let upstream;
    try {
      upstream = await fetch(config.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.apiKey}`
        },
        body: JSON.stringify({
          model: config.model,
          messages: providerMessages,
          tools: [...TOOL_SPECS, ...externalToolSpecs],
          tool_choice: 'auto',
          stream: false,
          temperature: 0.3,
          max_tokens: 500
        }),
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!upstream.ok) throw new Error(`Model provider returned ${upstream.status}.`);
    const providerText = await upstream.text();
    if (Buffer.byteLength(providerText) > MAX_PROVIDER_RESPONSE_BYTES) throw new Error('Model provider response was too large.');
    response = JSON.parse(providerText);
    const message = response?.choices?.[0]?.message;
    if (!message) throw new Error('Model provider returned no assistant message.');
    const calls = message.tool_calls;
    if (!Array.isArray(calls) || !calls.length) {
      const content = String(message.content || '').trim();
      if (content.length > MAX_MODEL_CONTENT_LENGTH) throw new Error('Model provider content was too long.');
      return { content, draft, mode: 'provider', model: config.model };
    }
    if (calls.length > 2) throw new Error('Model provider returned too many tool calls.');
    const assistantContent = typeof message.content === 'string' ? message.content : '';
    providerMessages.push({
      role: 'assistant',
      content: assistantContent,
      tool_calls: calls.slice(0, 2)
    });
    for (const call of calls.slice(0, 2)) {
      if (call.type !== 'function' || !call.id || !call.function?.name) throw new Error('Model provider returned an invalid tool call.');
      let args = {};
      try { args = JSON.parse(call.function.arguments || '{}'); } catch { throw new Error('Model provider returned invalid tool arguments.'); }
      const result = call.function.name.startsWith('mcp_') ?
        await integrationManager.callTool(call.function.name, args) :
        executeTool(call.function.name, args, context);
      if (result.draft) draft = result.draft;
      providerMessages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
    toolRound++;
  }
  throw new Error('Model provider exceeded the tool-call limit.');
}

function sendJson(response, status, value) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    ...securityHeaders(),
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store'
  });
  response.end(body);
}

function sendSse(response, result) {
  response.writeHead(200, {
    ...securityHeaders(),
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    'connection': 'keep-alive'
  });
  const text = result.content;
  for (let i = 0; i < text.length; i += 24) {
    response.write(`data: ${JSON.stringify({ type: 'chunk', text: text.slice(i, i + 24) })}\n\n`);
  }
  response.write(`data: ${JSON.stringify({ type: 'done', mode: result.mode, model: result.model, draft: result.draft })}\n\n`);
  response.end();
}

function securityHeaders() {
  return {
    'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'; frame-src 'none'; frame-ancestors 'none'; font-src 'self'; media-src 'none'; worker-src 'none'",
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'x-permitted-cross-domain-policies': 'none'
  };
}

function normalizeHostname(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!raw) return '';
  try {
    const parsed = new URL(raw.includes('://') ? raw : 'http://' + raw);
    return parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  } catch {
    return '';
  }
}

function createServer(options = {}) {
  const config = {
    baseUrl: (options.baseUrl || process.env.FITSTREAK_AI_BASE_URL || '').replace(/\/+$/, ''),
    apiKey: options.apiKey || process.env.FITSTREAK_AI_API_KEY || '',
    proxyToken: options.proxyToken || process.env.FITSTREAK_PROXY_TOKEN || '',
    model: options.model || process.env.FITSTREAK_AI_MODEL || 'minimind',
    timeoutMs: Number(options.timeoutMs || process.env.FITSTREAK_AI_TIMEOUT_MS || 20000),
    rateLimit: options.rateLimit || MAX_REQUESTS_PER_MINUTE
  };
  const providerConfigured = Boolean(config.baseUrl && config.apiKey && config.proxyToken);
  const localMiniMind = {
    url: (options.miniMindUrl || process.env.FITSTREAK_MINIMIND_URL || '').replace(/[/]+$/, ''),
    timeoutMs: Number(options.miniMindTimeoutMs || process.env.FITSTREAK_MINIMIND_TIMEOUT_MS || 120000)
  };
  // A missing local MiniMind must not disable the serverless provider/demo paths.
  const miniMindUnavailable = Boolean(options.miniMindUnavailable);
  const providerAuthRequired = Boolean(!localMiniMind.url && config.baseUrl && config.apiKey && !config.proxyToken);
  const hostedPlatform = Boolean(options.hostedPlatform ?? process.env.VERCEL);
  const configuredHosts = Array.isArray(options.allowedHosts) ? options.allowedHosts :
    String(options.allowedHosts ?? process.env.FITSTREAK_ALLOWED_HOSTS ?? '').split(',');
  const allowedHosts = new Set(configuredHosts.map(normalizeHostname).filter(Boolean));
  allowedHosts.add('localhost');
  const allowUnauthenticatedIntegrations =
    options.allowUnauthenticatedIntegrations === true ||
    process.env.FITSTREAK_ALLOW_UNAUTHENTICATED_INTEGRATIONS === 'true';
  const backendApi = createSupabaseBackend({
    url: options.supabaseUrl || process.env.SUPABASE_URL || '',
    anonKey: options.supabaseAnonKey || process.env.SUPABASE_ANON_KEY || '',
    timeoutMs: Number(options.supabaseTimeoutMs || process.env.SUPABASE_TIMEOUT_MS || 15000)
  });
  const turnstileVerifier = createTurnstileVerifier({
    secret: options.turnstileSecret || process.env.TURNSTILE_SECRET || '',
    verifyUrl: options.turnstileVerifyUrl || process.env.TURNSTILE_VERIFY_URL || 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
    timeoutMs: Number(options.turnstileTimeoutMs || process.env.TURNSTILE_TIMEOUT_MS || 5000),
    required: options.turnstileRequired ??
      (process.env.TURNSTILE_REQUIRED ? process.env.TURNSTILE_REQUIRED === 'true' : process.env.NODE_ENV === 'production')
  });
  const requests = new Map();
  const otpRequests = new Map();
  let mcpArgs = [];
  let mcpEnv = {};
  try {
    mcpArgs = options.mcpArgs || JSON.parse(process.env.FITSTREAK_MCP_ARGS || '[]');
    mcpEnv = options.mcpEnv || JSON.parse(process.env.FITSTREAK_MCP_ENV_JSON || '{}');
  } catch {
    mcpArgs = [];
    mcpEnv = {};
  }
  const integrationManager = new IntegrationManager({
    command: options.mcpCommand || process.env.FITSTREAK_MCP_COMMAND || '',
    args: mcpArgs,
    env: mcpEnv,
    timeoutMs: Number(options.mcpTimeoutMs || process.env.FITSTREAK_MCP_TIMEOUT_MS || 10000),
    maxResponseBytes: Number(options.mcpMaxResponseBytes || process.env.FITSTREAK_MCP_MAX_RESPONSE_BYTES || 1048576)
  });

  // Capture this before any await: serverless runtimes may release the request
  // socket once its body has been consumed.
  function clientAddress(request) {
    const address = request.socket?.remoteAddress;
    return typeof address === 'string' && address.length <= 128 ? address : '';
  }

  function hostAllowed(host) {
    if (hostedPlatform) return true;
    if (typeof host !== 'string' || /[@/?#\\\s]/.test(host)) return false;
    const hostname = normalizeHostname(host);
    if (!hostname) return false;
    return allowedHosts.has(hostname) || net.isIP(hostname) !== 0;
  }

  function rateLimited(address) {
    const now = Date.now();
    const entry = requests.get(address) || { count: 0, reset: now + 60000 };
    if (now > entry.reset) { entry.count = 0; entry.reset = now + 60000; }
    entry.count++;
    requests.set(address, entry);
    if (requests.size > 1000) for (const [key, value] of requests) if (now > value.reset) requests.delete(key);
    return entry.count > config.rateLimit;
  }

  function otpRateLimited(address, email) {
    const key = address + ':' + String(email || '').toLowerCase();
    const now = Date.now();
    const entry = otpRequests.get(key);
    if (!entry || now >= entry.reset) {
      otpRequests.set(key, { count: 1, reset: now + 60000 });
      return { limited: false, retryAfter: 0 };
    }
    if (entry.count >= 1) return { limited: true, retryAfter: Math.ceil((entry.reset - now) / 1000) };
    entry.count++;
    return { limited: false, retryAfter: 0 };
  }

  async function readBody(request) {
    const contentLength = Number(request.headers['content-length'] || 0);
    if (contentLength > MAX_BODY_BYTES) throw new Error('Request exceeds the 100 KB limit.');
    let bytes = 0;
    const chunks = [];
    for await (const chunk of request) {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) throw new Error('Request exceeds the 100 KB limit.');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }

  function requestAllowed(request, response) {
    const origin = request.headers.origin;
    const host = request.headers.host;
    const fetchSite = request.headers['sec-fetch-site'];
    try {
      if (!host || !hostAllowed(host)) {
        sendJson(response, 403, { error: 'Request host is not allowed.' });
        return false;
      }
      if (!origin) {
        if (fetchSite !== 'same-origin') {
          sendJson(response, 403, { error: 'Request origin is not allowed.' });
          return false;
        }
        return true;
      }
      if (new URL(origin).host !== host) {
        sendJson(response, 403, { error: 'Request origin is not allowed.' });
        return false;
      }
    } catch {
      sendJson(response, 403, { error: 'Request origin is not allowed.' });
      return false;
    }
    return true;
  }

  function providerRequestAllowed(request, response) {
    if (providerAuthRequired) {
      sendJson(response, 503, { error: 'Provider mode requires a server proxy token.' });
      return false;
    }
    if (providerConfigured) {
      const supplied = request.headers['x-fitstreak-proxy-token'];
      const suppliedBuffer = Buffer.from(typeof supplied === 'string' ? supplied : '');
      const expectedBuffer = Buffer.from(config.proxyToken);
      if (suppliedBuffer.length !== expectedBuffer.length ||
          !crypto.timingSafeEqual(suppliedBuffer, expectedBuffer)) {
        sendJson(response, 401, { error: 'Unauthorized.' });
        return false;
      }
    }
    return true;
  }

  function integrationMutationAllowed(request, response) {
    if (providerConfigured || providerAuthRequired) {
      return providerRequestAllowed(request, response);
    }
    if (process.env.NODE_ENV === 'production' && !allowUnauthenticatedIntegrations) {
      sendJson(response, 403, {
        error: 'Integration changes require authenticated proxy access in production.'
      });
      return false;
    }
    return true;
  }

  async function handleCoach(request, response) {
    const remoteAddress = clientAddress(request);
    if (!requestAllowed(request, response)) return;
    if (!providerRequestAllowed(request, response)) return;
    const contentType = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') {
      sendJson(response, 415, { error: 'Content-Type must be application/json.' });
      return;
    }
    if (rateLimited(remoteAddress || 'unknown')) {
      sendJson(response, 429, { error: 'Too many requests. Try again later.' });
      return;
    }
    try {
      const body = await readBody(request);
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('Request body must be a JSON object.');
      }
      const messages = validateMessages(body.messages);
      const context = validateContext(body.context);
      if (miniMindUnavailable) {
        sendJson(response, 503, { error: 'MiniMind is currently unavailable.' });
        return;
      }
        const task = classifyCoachTask(messages.at(-1).content);
        const calculated = localMiniMind.url ? calculatedCoachResponse(task, context) : null;
        const result = calculated || (localMiniMind.url
          ? await miniMindResponse(messages, context, {
          week: weeklySummary(context), month: monthlySummary(context),
          goal: executeTool('get_goal_status', {}, context)
          }, { ...localMiniMind, task })
        : providerConfigured
          ? await providerResponse(messages, context, config, integrationManager)
            : demoResponse(messages, context, integrationManager));
      if (localMiniMind.url) {
        const draft = parseActivityDraft(messages.at(-1).content, context);
        if (draft) {
          result.draft = draft;
          result.content = `A draft for ${draft.type}, ${draft.date}, ${draft.duration} minutes, energy ${draft.energy} is ready for review. Nothing has been saved.`;
        }
      }
      if (body.stream || request.headers.accept?.includes('text/event-stream')) sendSse(response, result);
      else sendJson(response, 200, result);
    } catch (error) {
      const status = error instanceof SyntaxError ||
        /Request exceeds|Messages|Context|Message content|invalid|valid|body/.test(error.message) ? 400 : 502;
      sendJson(response, status, { error: status === 400 ? error.message : 'The AI service could not complete the request.' });
    }
  }

  async function handleIntegration(request, response, url) {
      if (!requestAllowed(request, response)) return;
      const isStatus = request.method === 'GET' && url.pathname === '/api/integrations/status';
      if (!isStatus && !integrationMutationAllowed(request, response)) return;
      if (isStatus) {
        sendJson(response, 200, integrationManager.status());
        return;
      }
      const contentType = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (contentType !== 'application/json') {
        sendJson(response, 415, { error: 'Content-Type must be application/json.' });
        return;
      }
      try {
        const body = await readBody(request);
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Request body must be a JSON object.');
        if (url.pathname === '/api/integrations/consent') {
          const permissions = Array.isArray(body.permissions) ? body.permissions : [body.permission];
          if (!permissions.every(permission => Object.values(PERMISSIONS).includes(permission))) {
            throw new Error('Unknown integration permission.');
          }
          permissions.forEach(permission => integrationManager.grant(permission));
          sendJson(response, 200, integrationManager.status());
          return;
        }
        if (url.pathname === '/api/integrations/revoke') {
          if (!Object.values(PERMISSIONS).includes(body.permission)) throw new Error('Unknown integration permission.');
          integrationManager.revoke(body.permission);
          sendJson(response, 200, integrationManager.status());
          return;
        }
        if (url.pathname === '/api/integrations/connect') {
          await integrationManager.connect();
          sendJson(response, 200, integrationManager.status());
          return;
        }
        if (url.pathname === '/api/integrations/disconnect') {
          await integrationManager.disconnect();
          sendJson(response, 200, integrationManager.status());
          return;
        }
        sendJson(response, 404, { error: 'Integration endpoint not found.' });
      } catch (error) {
        const status = /permission|body|configured|not configured/.test(error.message) ? 400 : 502;
        sendJson(response, status, { error: status === 400 ? error.message : 'Integration request failed.' });
    }
  }

  function bearerToken(request) {
    const value = request.headers.authorization;
    if (typeof value !== 'string' || !/^Bearer\s+\S+$/i.test(value)) return null;
    return value.replace(/^Bearer\s+/i, '');
  }

  function backendError(response, error) {
    if (error instanceof BackendError) {
    sendJson(response, error.status, { error: { code: error.code, message: error.message } });
    return;
    }
    sendJson(response, 502, { error: { code: 'backend_unavailable', message: 'Backend service is unavailable.' } });
  }

  async function handleBackend(request, response, url) {
    const remoteAddress = clientAddress(request);
    if (!requestAllowed(request, response)) return;
    if (!backendApi.configured) {
    sendJson(response, 503, { error: { code: 'backend_not_configured', message: 'Supabase backend is not configured.' } });
    return;
    }
    const method = request.method;
    const pathname = url.pathname;
    const protectedRoute = pathname !== '/api/auth/signup' && pathname !== '/api/auth/signin' &&
    pathname !== '/api/auth/otp/request' && pathname !== '/api/auth/otp/resend' &&
    pathname !== '/api/auth/otp/verify' && pathname !== '/api/auth/session/refresh' &&
    pathname !== '/api/auth/recovery/request' &&
    pathname !== '/api/auth/recovery/reset';
    const token = bearerToken(request);
    if (protectedRoute && !token) {
    sendJson(response, 401, { error: { code: 'missing_token', message: 'Bearer token is required.' } });
    return;
    }
    const contentType = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (method !== 'GET' && contentType !== 'application/json') {
    sendJson(response, 415, { error: { code: 'unsupported_content_type', message: 'Content-Type must be application/json.' } });
    return;
    }
    try {
    let body = null;
    if (method !== 'GET') {
      try {
        body = await readBody(request);
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw new BackendError(400, 'invalid_json', 'Request body must be valid JSON.');
        }
        if (/Request exceeds the 100 KB limit/.test(error?.message || '')) {
          throw new BackendError(413, 'request_too_large', 'Request body is too large.');
        }
        throw error;
      }
    }
    if (body !== null && (!body || typeof body !== 'object' || Array.isArray(body))) {
      throw new BackendError(400, 'invalid_request', 'Request body must be a JSON object.');
    }
    let result;
    const turnstileRoute = method === 'POST' &&
      (pathname === '/api/auth/signup' || pathname === '/api/auth/otp/request' ||
       pathname === '/api/auth/otp/resend' || pathname === '/api/auth/recovery/request');
    if (turnstileRoute) {
      const verification = await turnstileVerifier.verify(body?.turnstile_token, remoteAddress || undefined);
      if (!verification.verified) {
        sendJson(response, verification.configured ? 403 : 503, {
          error: {
            code: verification.configured ? 'turnstile_failed' : 'turnstile_not_configured',
            message: verification.configured ? 'Turnstile verification failed.' : 'Turnstile is required but not configured.'
          }
        });
        return;
      }
    }
    if (method === 'POST' && (pathname === '/api/auth/otp/request' || pathname === '/api/auth/otp/resend')) {
      const limit = otpRateLimited(remoteAddress || 'unknown', body?.email);
      if (limit.limited) {
        sendJson(response, 429, {
          error: { code: 'otp_cooldown', message: 'OTP resend cooldown is active.' },
          retry_after_seconds: limit.retryAfter
        });
        return;
      }
    }
    if (method === 'POST' && pathname === '/api/auth/signup') result = await backendApi.signup(body);
    else if (method === 'POST' && pathname === '/api/auth/signin') result = await backendApi.signin(body);
    else if (method === 'POST' && pathname === '/api/auth/logout') { await backendApi.logout(token); result = { logged_out: true }; }
    else if (method === 'GET' && pathname === '/api/auth/session') result = { user: await backendApi.authSession(token) };
    else if (method === 'POST' && pathname === '/api/auth/session/refresh') result = await backendApi.refreshSession(body);
    else if (method === 'POST' && (pathname === '/api/auth/otp/request' || pathname === '/api/auth/otp/resend')) result = await backendApi.otpRequest(body);
    else if (method === 'POST' && pathname === '/api/auth/otp/verify') result = await backendApi.otpVerify(body);
    else if (method === 'POST' && pathname === '/api/auth/recovery/request') result = await backendApi.recoveryRequest(body);
    else if (method === 'POST' && pathname === '/api/auth/recovery/reset') result = await backendApi.recoveryReset(body);
    else if (method === 'GET' && pathname === '/api/profile') result = await backendApi.getProfile(token);
    else if (method === 'PATCH' && pathname === '/api/profile') result = await backendApi.updateProfile(token, body);
    else if (method === 'GET' && pathname === '/api/activities') result = await backendApi.listActivities(token, Object.fromEntries(url.searchParams));
    else if (method === 'POST' && pathname === '/api/activities') result = await backendApi.createActivity(token, body);
    else if (method === 'PATCH' && /^\/api\/activities\/[^/]+$/.test(pathname)) result = await backendApi.updateActivity(token, pathname.split('/').pop(), body);
    else if (method === 'DELETE' && /^\/api\/activities\/[^/]+$/.test(pathname)) result = await backendApi.deleteActivity(token, pathname.split('/').pop());
    else if (method === 'GET' && pathname === '/api/goals') result = await backendApi.getGoal(token);
    else if (method === 'PUT' && pathname === '/api/goals') result = await backendApi.upsertGoal(token, body);
    else if (method === 'GET' && pathname === '/api/preferences') result = await backendApi.getPreferences(token);
    else if (method === 'PUT' && pathname === '/api/preferences') result = await backendApi.upsertPreferences(token, body);
    else if (method === 'GET' && pathname === '/api/conversations') result = await backendApi.listConversations(token, Object.fromEntries(url.searchParams));
    else if (method === 'POST' && pathname === '/api/conversations') result = await backendApi.createConversation(token, body);
    else if (method === 'POST' && /^\/api\/conversations\/[^/]+\/members$/.test(pathname)) {
      result = await backendApi.addConversationMember(token, pathname.split('/')[3], body);
    } else if (method === 'DELETE' && /^\/api\/conversations\/[^/]+\/members\/[^/]+$/.test(pathname)) {
      const parts = pathname.split('/');
      result = await backendApi.removeConversationMember(token, parts[3], parts[5]);
    } else if (method === 'GET' && /^\/api\/conversations\/[^/]+\/messages$/.test(pathname)) {
      result = await backendApi.listMessages(token, pathname.split('/')[3], Object.fromEntries(url.searchParams));
    } else if (method === 'POST' && /^\/api\/conversations\/[^/]+\/messages$/.test(pathname)) {
      result = await backendApi.sendMessage(token, pathname.split('/')[3], body);
    } else {
      sendJson(response, 404, { error: { code: 'not_found', message: 'Backend route not found.' } });
      return;
    }
    sendJson(response, method === 'POST' && pathname === '/api/auth/signup' ? 201 : 200, result);
    } catch (error) {
    backendError(response, error);
    }
  }

  function serveStatic(request, response) {
    let pathname;
    try {
      const url = new URL(request.url, 'http://localhost');
      pathname = decodeURIComponent(url.pathname);
    } catch {
      response.writeHead(400, securityHeaders());
      response.end('Bad request');
      return;
    }
    if (pathname === '/') pathname = '/index.html';
    const resolved = path.resolve(ROOT, '.' + pathname);
    if (!resolved.startsWith(ROOT + path.sep)) {
      response.writeHead(403, securityHeaders());
      response.end('Forbidden');
      return;
    }
    const allowed = new Set(['/index.html', '/styles.css', '/store.js', '/app.js', '/product.js']);
    if (!allowed.has(pathname)) {
      response.writeHead(404, securityHeaders());
      response.end('Not found');
      return;
    }
    fs.readFile(resolved, (error, data) => {
      if (error) {
        response.writeHead(404, securityHeaders());
        response.end('Not found');
        return;
      }
      const ext = path.extname(resolved);
      const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
      response.writeHead(200, { ...securityHeaders(), 'content-type': types[ext], 'cache-control': 'no-cache' });
      response.end(data);
    });
  }

  const server = http.createServer((request, response) => {
    let url;
    try {
      url = new URL(request.url, 'http://localhost');
    } catch {
      sendJson(response, 400, { error: 'Bad request URL.' });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/api/coach') {
      handleCoach(request, response).catch(() => sendJson(response, 500, { error: 'Unexpected server error.' }));
      return;
    }
    if (url.pathname.startsWith('/api/integrations/')) {
      handleIntegration(request, response, url).catch(() => sendJson(response, 500, { error: 'Unexpected integration error.' }));
      return;
    }
    if (url.pathname.startsWith('/api/auth/') || url.pathname.startsWith('/api/profile') ||
        url.pathname.startsWith('/api/activities') || url.pathname.startsWith('/api/goals') ||
        url.pathname.startsWith('/api/preferences') || url.pathname.startsWith('/api/conversations')) {
      handleBackend(request, response, url).catch(() => sendJson(response, 500, { error: { code: 'backend_error', message: 'Unexpected backend error.' } }));
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/health') {
      sendJson(response, 200, {
        status: 'ok',
        mode: miniMindUnavailable ? 'minimind-unavailable' : localMiniMind.url ? 'minimind' : providerConfigured ? 'provider' : providerAuthRequired ? 'provider-auth-required' : 'development-demo',
        model: miniMindUnavailable || localMiniMind.url ? 'minimind-768' : providerConfigured ? config.model : providerAuthRequired ? 'provider-auth-required' : 'deterministic-development-demo'
      });
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/coach/health') {
      if (miniMindUnavailable || !localMiniMind.url) { sendJson(response, 503, { status: 'unavailable' }); return; }
      miniMindHealth(localMiniMind.url).then(ready => {
        sendJson(response, ready ? 200 : 503, { status: ready ? 'ready' : 'unavailable', model: 'minimind-768' });
      }).catch(() => sendJson(response, 503, { status: 'unavailable', model: 'minimind-768' }));
      return;
    }
    if (request.method === 'GET') {
      serveStatic(request, response);
      return;
    }
    response.writeHead(405, securityHeaders());
    response.end('Method not allowed');
  });
  server.on('close', () => { integrationManager.disconnect().catch(() => {}); });
  return server;
}

if (require.main === module) {
  (async () => {
    let managed;
    try {
      managed = await startManagedMiniMind();
    } catch (error) {
      console.error('MiniMind could not start:', error.message);
      if (process.env.NODE_ENV === 'production') {
        process.exitCode = 1;
        return;
      }
    }
    const port = Number(process.env.PORT || 8000);
    const host = process.env.FITSTREAK_HOST || '127.0.0.1';
    const server = createServer({ miniMindUrl: managed?.url });
    server.on('close', () => managed?.stop());
    server.on('error', error => {
      managed?.stop();
      console.error('FITSTREAK could not listen:', error.message);
      process.exitCode = 1;
    });
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => { managed?.stop(); server.close(); });
    }
    server.listen(port, host, () => {
      console.log(`FITSTREAK listening on ${host}:${server.address().port}`);
      console.log(managed ? 'MiniMind is ready.' : 'AI Coach is using the labelled development demo (no local MiniMind was started).');
    });
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { createServer, validateContext, validateMessages, executeTool, demoResponse, classifyCoachTask, calculatedCoachResponse };
