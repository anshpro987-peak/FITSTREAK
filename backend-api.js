'use strict';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPES = new Set(['Walking', 'Running', 'Cycling', 'Strength', 'Yoga', 'Swimming', 'Other']);

class BackendError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'BackendError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function assertObject(value, name = 'body') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BackendError(400, 'invalid_request', `${name} must be an object.`);
}

function assertEmail(value) {
  if (typeof value !== 'string' || value.length > 320 || !EMAIL_RE.test(value)) {
    throw new BackendError(400, 'invalid_email', 'A valid email is required.');
  }
  return value.trim().toLowerCase();
}

function assertPassword(value) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 72) {
    throw new BackendError(400, 'invalid_password', 'Password must be 8–72 characters.');
  }
}

function assertUuid(value, name = 'id') {
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw new BackendError(400, 'invalid_id', `${name} must be a UUID.`);
}

function assertDate(value, name = 'date') {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BackendError(400, 'invalid_date', `${name} must be YYYY-MM-DD.`);
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new BackendError(400, 'invalid_date', `${name} must be a real calendar date.`);
  }
}

function validateActivity(value) {
  assertObject(value, 'activity');
  assertDate(value.date);
  if (!TYPES.has(value.type)) throw new BackendError(400, 'invalid_activity_type', 'Activity type is invalid.');
  if (!Number.isInteger(value.duration) || value.duration < 1 || value.duration > 1440) {
    throw new BackendError(400, 'invalid_duration', 'Duration must be 1–1,440 whole minutes.');
  }
  if (!Number.isInteger(value.energy) || value.energy < 1 || value.energy > 5) {
    throw new BackendError(400, 'invalid_energy', 'Energy must be 1–5.');
  }
  return { date: value.date, type: value.type, duration: value.duration, energy: value.energy };
}

function validateProfile(value) {
  assertObject(value, 'profile');
  const allowed = new Set(['display_name', 'avatar_url', 'timezone']);
  const keys = Object.keys(value);
  if (keys.some(key => !allowed.has(key))) throw new BackendError(400, 'invalid_profile_field', 'Profile contains an unsupported field.');
  const result = {};
  if (Object.hasOwn(value, 'display_name')) {
    if (typeof value.display_name !== 'string' || value.display_name.length > 80) {
      throw new BackendError(400, 'invalid_display_name', 'Display name must be 1–80 characters.');
    }
    result.display_name = value.display_name.trim();
  }
  if (Object.hasOwn(value, 'avatar_url')) {
    if (value.avatar_url !== null && (typeof value.avatar_url !== 'string' || value.avatar_url.length > 500)) {
      throw new BackendError(400, 'invalid_avatar_url', 'Avatar URL is invalid.');
    }
    result.avatar_url = value.avatar_url;
  }
  if (Object.hasOwn(value, 'timezone')) {
    if (typeof value.timezone !== 'string' || value.timezone.length > 80) {
      throw new BackendError(400, 'invalid_timezone', 'Timezone is invalid.');
    }
    result.timezone = value.timezone;
  }
  if (!Object.keys(result).length) throw new BackendError(400, 'empty_profile_update', 'At least one profile field is required.');
  return result;
}

function validateGoal(value) {
  assertObject(value, 'goal');
  if (!Number.isInteger(value.goal_minutes) || value.goal_minutes < 1 || value.goal_minutes > 10080) {
    throw new BackendError(400, 'invalid_goal', 'Goal must be 1–10,080 whole minutes.');
  }
  return { goal_minutes: value.goal_minutes };
}

function validatePreferences(value) {
  assertObject(value, 'preferences');
  const allowed = new Set(['plans', 'challenge', 'reminder']);
  if (Object.keys(value).some(key => !allowed.has(key))) throw new BackendError(400, 'invalid_preference_field', 'Preferences contain an unsupported field.');
  const result = {};
  if (Object.hasOwn(value, 'plans')) {
    if (!Array.isArray(value.plans) || value.plans.length > 500) throw new BackendError(400, 'invalid_plans', 'Plans must be an array of at most 500 items.');
    result.plans = value.plans.map(plan => {
      assertObject(plan, 'plan');
      if (typeof plan.id !== 'string' || plan.id.length < 1 || plan.id.length > 128) {
        throw new BackendError(400, 'invalid_plan_id', 'Plan id is invalid.');
      }
      assertDate(plan.date);
      if (!TYPES.has(plan.type)) throw new BackendError(400, 'invalid_plan_type', 'Plan type is invalid.');
      if (!Number.isInteger(plan.duration) || plan.duration < 1 || plan.duration > 1440) {
        throw new BackendError(400, 'invalid_plan_duration', 'Plan duration is invalid.');
      }
      return { id: plan.id, date: plan.date, type: plan.type, duration: plan.duration };
    });
  }
  if (Object.hasOwn(value, 'challenge')) {
    if (value.challenge !== null && (!Number.isInteger(value.challenge) || value.challenge < 1 || value.challenge > 7)) {
      throw new BackendError(400, 'invalid_challenge', 'Challenge must be 1–7 or null.');
    }
    result.challenge = value.challenge;
  }
  if (Object.hasOwn(value, 'reminder')) {
    if (typeof value.reminder !== 'boolean') throw new BackendError(400, 'invalid_reminder', 'Reminder must be boolean.');
    result.reminder = value.reminder;
  }
  if (!Object.keys(result).length) throw new BackendError(400, 'empty_preferences', 'At least one preference is required.');
  return result;
}

function validateMessage(value) {
  assertObject(value, 'message');
  if (typeof value.body !== 'string' || value.body.trim().length < 1 || value.body.length > 4000) {
    throw new BackendError(400, 'invalid_message', 'Message must be 1–4,000 characters.');
  }
  if (typeof value.client_message_id !== 'string' || value.client_message_id.length < 1 || value.client_message_id.length > 128) {
    throw new BackendError(400, 'invalid_client_message_id', 'client_message_id is required and must be 1–128 characters.');
  }
  return { body: value.body.trim(), client_message_id: value.client_message_id };
}

function validateConversation(value) {
  assertObject(value, 'conversation');
  if (value.title !== undefined && (typeof value.title !== 'string' || value.title.length > 120)) {
    throw new BackendError(400, 'invalid_title', 'Conversation title must be 1–120 characters.');
  }
  if (!Array.isArray(value.member_ids) || value.member_ids.length > 20) {
    throw new BackendError(400, 'invalid_members', 'member_ids must contain at most 20 UUIDs.');
  }
  value.member_ids.forEach(id => assertUuid(id, 'member_id'));
  return { title: typeof value.title === 'string' ? value.title.trim() : '', member_ids: [...new Set(value.member_ids)] };
}

function parsePagination(query) {
  const limit = Math.min(100, Math.max(1, Number(query.limit || 25)));
  const offset = Math.max(0, Number(query.offset || 0));
  if (!Number.isInteger(limit) || !Number.isInteger(offset)) throw new BackendError(400, 'invalid_pagination', 'Pagination is invalid.');
  return { limit, offset };
}

function parseSupabaseError(response, payload) {
  const code = payload?.code || payload?.error_code || 'supabase_error';
  const message = payload?.msg || payload?.error_description || payload?.message || 'Supabase request failed.';
  if (response.status === 401 || response.status === 403) return new BackendError(response.status, code, 'Authentication or authorization failed.');
  if (response.status === 429) return new BackendError(429, code, 'Too many requests. Try again later.');
  if (response.status >= 500) return new BackendError(502, code, 'Database service is unavailable.');
  return new BackendError(response.status || 400, code, message);
}

function createTurnstileVerifier(options = {}) {
  const secret = options.secret || '';
  const verifyUrl = options.verifyUrl || 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number(options.timeoutMs || 5000);
  const required = Boolean(options.required);
  const configured = Boolean(secret);

  async function verify(token, remoteIp) {
    if (!configured) return { configured: false, verified: !required };
    if (typeof token !== 'string' || token.length < 1 || token.length > 2048) {
      return { configured: true, verified: false };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const body = new URLSearchParams({ secret, response: token });
      if (remoteIp) body.set('remoteip', remoteIp);
      const response = await fetchImpl(verifyUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: controller.signal
      });
      if (!response.ok) return { configured: true, verified: false };
      const payload = await response.json();
      return { configured: true, verified: payload?.success === true };
    } catch {
      return { configured: true, verified: false };
    } finally {
      clearTimeout(timer);
    }
  }

  return { configured, required, verify };
}

function createSupabaseBackend(options = {}) {
  const url = (options.url || process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const anonKey = options.anonKey || process.env.SUPABASE_ANON_KEY || '';
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number(options.timeoutMs || 15000);
  const configured = Boolean(url && anonKey);

  async function request(path, { token, method = 'GET', body, query, headers = {} } = {}) {
    if (!configured) throw new BackendError(503, 'backend_not_configured', 'Supabase backend is not configured.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const search = query ? '?' + new URLSearchParams(query).toString() : '';
      const response = await fetchImpl(url + path + search, {
        method,
        headers: {
          apikey: anonKey,
          ...(token ? { authorization: 'Bearer ' + token } : {}),
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...headers
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
      const text = await response.text();
      let payload = null;
      if (text) {
        try { payload = JSON.parse(text); } catch { payload = null; }
      }
      if (!response.ok) throw parseSupabaseError(response, payload);
      return payload;
    } catch (error) {
      if (error instanceof BackendError) throw error;
      throw new BackendError(502, 'supabase_unavailable', 'Supabase request failed.');
    } finally {
      clearTimeout(timer);
    }
  }

  async function authSession(token) {
    if (!token) throw new BackendError(401, 'missing_token', 'Bearer token is required.');
    const user = await request('/auth/v1/user', { token });
    if (!user || !user.id) throw new BackendError(401, 'invalid_session', 'Session is invalid.');
    return user;
  }

  async function signup(body) {
    assertObject(body);
    const email = assertEmail(body.email);
    assertPassword(body.password);
    const payload = await request('/auth/v1/signup', {
      method: 'POST',
      body: { email, password: body.password }
    });
    const session = payload.session || null;
    return {
      user: payload.user ? { id: payload.user.id, email: payload.user.email } : null,
      session: session ? {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_at: session.expires_at
      } : null,
      verification_required: !session
    };
  }

  async function signin(body) {
    assertObject(body);
    const email = assertEmail(body.email);
    assertPassword(body.password);
    const payload = await request('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email, password: body.password }
    });
    return {
      user: payload.user ? { id: payload.user.id, email: payload.user.email } : null,
      session: {
        access_token: payload.access_token,
        refresh_token: payload.refresh_token,
        expires_at: payload.expires_at
      }
    };
  }

  async function logout(token) {
    await request('/auth/v1/logout', { token, method: 'POST' });
    return null;
  }

  async function refreshSession(body) {
    assertObject(body);
    if (typeof body.refresh_token !== 'string' || body.refresh_token.length < 1) {
      throw new BackendError(400, 'invalid_refresh_token', 'Refresh token is required.');
    }
    const payload = await request('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: body.refresh_token }
    });
    return {
      user: payload.user ? { id: payload.user.id, email: payload.user.email } : null,
      session: {
        access_token: payload.access_token,
        refresh_token: payload.refresh_token,
        expires_at: payload.expires_at
      }
    };
  }

  async function otpRequest(body) {
    assertObject(body);
    const email = assertEmail(body.email);
    await request('/auth/v1/otp', {
      method: 'POST',
      body: { email, create_user: body.create_user !== false }
    });
    return { accepted: true, delivery_not_verified: true, cooldown_seconds: 60 };
  }

  async function otpVerify(body) {
    assertObject(body);
    const email = assertEmail(body.email);
    if (typeof body.token !== 'string' || body.token.length < 4 || body.token.length > 12) {
      throw new BackendError(400, 'invalid_otp', 'OTP code is invalid.');
    }
    const payload = await request('/auth/v1/verify', {
      method: 'POST',
      body: { email, token: body.token, type: 'email' }
    });
    return {
      user: payload.user ? { id: payload.user.id, email: payload.user.email } : null,
      session: payload.access_token ? {
        access_token: payload.access_token,
        refresh_token: payload.refresh_token,
        expires_at: payload.expires_at
      } : null,
      verified: true
    };
  }

  async function recoveryRequest(body) {
    assertObject(body);
    const email = assertEmail(body.email);
    await request('/auth/v1/recover', { method: 'POST', body: { email } });
    return { accepted: true, delivery_not_verified: true, cooldown_seconds: 60 };
  }

  async function recoveryReset(body) {
    assertObject(body);
    const email = assertEmail(body.email);
    assertPassword(body.password);
    if (typeof body.token !== 'string' || body.token.length < 4 || body.token.length > 12) {
      throw new BackendError(400, 'invalid_otp', 'Recovery code is invalid.');
    }
    const verified = await request('/auth/v1/verify', {
      method: 'POST',
      body: { email, token: body.token, type: 'recovery' }
    });
    const token = verified.access_token;
    if (!token) throw new BackendError(400, 'invalid_recovery', 'Recovery code was not accepted.');
    const updated = await request('/auth/v1/user', {
      token,
      method: 'PUT',
      body: { password: body.password }
    });
    return {
      user: updated ? { id: updated.id, email: updated.email } : null,
      session: {
        access_token: verified.access_token,
        refresh_token: verified.refresh_token,
        expires_at: verified.expires_at
      }
    };
  }

  async function getProfile(token) {
    const user = await authSession(token);
    const rows = await request('/rest/v1/profiles', {
      token,
      query: { select: '*', id: 'eq.' + user.id, limit: '1' }
    });
    return rows[0] || null;
  }

  async function updateProfile(token, body) {
    const user = await authSession(token);
    const patch = validateProfile(body);
    const rows = await request('/rest/v1/profiles', {
      token,
      method: 'PATCH',
      query: { id: 'eq.' + user.id },
      headers: { Prefer: 'return=representation' },
      body: patch
    });
    return rows[0] || null;
  }

  async function listActivities(token, query = {}) {
    const user = await authSession(token);
    const pagination = parsePagination(query);
    const params = {
      select: '*',
      user_id: 'eq.' + user.id,
      order: 'date.desc,created_at.desc',
      limit: String(pagination.limit),
      offset: String(pagination.offset)
    };
    if (query.from) assertDate(query.from, 'from');
    if (query.to) assertDate(query.to, 'to');
    if (query.from && query.to) params.and = `(date.gte.${query.from},date.lte.${query.to})`;
    else if (query.from) params.date = 'gte.' + query.from;
    else if (query.to) params.date = 'lte.' + query.to;
    if (query.type) {
      if (!TYPES.has(query.type)) throw new BackendError(400, 'invalid_activity_type', 'Activity type is invalid.');
      params.type = 'eq.' + query.type;
    }
    const rows = await request('/rest/v1/activities', { token, query: params });
    return { items: rows, limit: pagination.limit, offset: pagination.offset, has_more: rows.length === pagination.limit };
  }

  async function createActivity(token, body) {
    const user = await authSession(token);
    const activity = validateActivity(body);
    const rows = await request('/rest/v1/activities', {
      token,
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: { ...activity, user_id: user.id }
    });
    return rows[0];
  }

  async function updateActivity(token, id, body) {
    const user = await authSession(token);
    assertUuid(id, 'activity.id');
    const patch = validateActivity(body);
    const rows = await request('/rest/v1/activities', {
      token,
      method: 'PATCH',
      query: { id: 'eq.' + id, user_id: 'eq.' + user.id },
      headers: { Prefer: 'return=representation' },
      body: patch
    });
    if (!rows.length) throw new BackendError(404, 'activity_not_found', 'Activity was not found.');
    return rows[0];
  }

  async function deleteActivity(token, id) {
    const user = await authSession(token);
    assertUuid(id, 'activity.id');
    await request('/rest/v1/activities', {
      token,
      method: 'DELETE',
      query: { id: 'eq.' + id, user_id: 'eq.' + user.id },
      headers: { Prefer: 'return=minimal' }
    });
    return { deleted: true };
  }

  async function getGoal(token) {
    const user = await authSession(token);
    const rows = await request('/rest/v1/goals', {
      token,
      query: { select: '*', user_id: 'eq.' + user.id, limit: '1' }
    });
    return rows[0] || null;
  }

  async function upsertGoal(token, body) {
    const user = await authSession(token);
    const goal = validateGoal(body);
    const rows = await request('/rest/v1/goals?on_conflict=user_id', {
      token,
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: { ...goal, user_id: user.id }
    });
    return rows[0];
  }

  async function getPreferences(token) {
    const user = await authSession(token);
    const rows = await request('/rest/v1/preferences', {
      token,
      query: { select: '*', user_id: 'eq.' + user.id, limit: '1' }
    });
    return rows[0] || null;
  }

  async function upsertPreferences(token, body) {
    const user = await authSession(token);
    const prefs = validatePreferences(body);
    const rows = await request('/rest/v1/preferences?on_conflict=user_id', {
      token,
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: { ...prefs, user_id: user.id }
    });
    return rows[0];
  }

  async function listConversations(token, query = {}) {
    await authSession(token);
    const pagination = parsePagination(query);
    const rows = await request('/rest/v1/rpc/list_conversations', {
      token,
      method: 'POST',
      body: { p_limit: pagination.limit, p_offset: pagination.offset }
    });
    return { items: rows, limit: pagination.limit, offset: pagination.offset, has_more: rows.length === pagination.limit };
  }

  async function createConversation(token, body) {
    await authSession(token);
    const conversation = validateConversation(body);
    const result = await request('/rest/v1/rpc/create_conversation', {
      token,
      method: 'POST',
      body: { p_member_ids: conversation.member_ids, p_title: conversation.title }
    });
    return { conversation_id: result };
  }

  async function addConversationMember(token, conversationId, body) {
    await authSession(token);
    assertUuid(conversationId, 'conversation_id');
    assertObject(body);
    assertUuid(body.user_id, 'user_id');
    await request('/rest/v1/rpc/add_conversation_member', {
      token,
      method: 'POST',
      body: { p_conversation_id: conversationId, p_user_id: body.user_id }
    });
    return { added: true };
  }

  async function removeConversationMember(token, conversationId, memberId) {
    await authSession(token);
    assertUuid(conversationId, 'conversation_id');
    assertUuid(memberId, 'member_id');
    await request('/rest/v1/rpc/remove_conversation_member', {
      token,
      method: 'POST',
      body: { p_conversation_id: conversationId, p_user_id: memberId }
    });
    return { removed: true };
  }

  async function listMessages(token, conversationId, query = {}) {
    await authSession(token);
    assertUuid(conversationId, 'conversation_id');
    const pagination = parsePagination(query);
    const rows = await request('/rest/v1/rpc/list_messages', {
      token,
      method: 'POST',
      body: { p_conversation_id: conversationId, p_limit: pagination.limit, p_offset: pagination.offset }
    });
    return { items: rows, limit: pagination.limit, offset: pagination.offset, has_more: rows.length === pagination.limit };
  }

  async function sendMessage(token, conversationId, body) {
    const user = await authSession(token);
    assertUuid(conversationId, 'conversation_id');
    const message = validateMessage(body);
    const rows = await request('/rest/v1/messages', {
      token,
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: {
        conversation_id: conversationId,
        sender_id: user.id,
        client_message_id: message.client_message_id,
        body: message.body
      }
    });
    return rows[0];
  }

  return {
    configured,
    signup,
    signin,
    logout,
    refreshSession,
    authSession,
    otpRequest,
    otpVerify,
    recoveryRequest,
    recoveryReset,
    getProfile,
    updateProfile,
    listActivities,
    createActivity,
    updateActivity,
    deleteActivity,
    getGoal,
    upsertGoal,
    getPreferences,
    upsertPreferences,
    listConversations,
    createConversation,
    addConversationMember,
    removeConversationMember,
    listMessages,
    sendMessage
  };
}

module.exports = {
  BackendError,
  createSupabaseBackend,
  createTurnstileVerifier,
  validateActivity,
  validateProfile,
  validateGoal,
  validatePreferences,
  validateMessage,
  validateConversation
};
