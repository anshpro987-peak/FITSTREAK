// Local product tools and the server-backed coach interface.
(() => {
  'use strict';
  const app = window.fitstreakApp;
  if (!app) return;
  const $ = id => document.getElementById(id);
  const types = ['Walking', 'Running', 'Cycling', 'Strength', 'Yoga', 'Swimming', 'Other'];
  const prefsKey = 'fitstreak.product.v1';
  const chatKey = 'fitstreak.coach.session.v1';
  function el(tag, text, className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
  }
  function button(text, action) {
    const node = el('button', text, 'secondary');
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }
  function message(text) {
    $('product-status').textContent = text;
  }
  let prefs = { plans: [], challenge: null, reminder: false };
  let prefsReadable = true;
  let prefsRaw = null;
  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }
  function validPrefs(data) {
    return !!data && Array.isArray(data.plans) && data.plans.length <= 500 &&
      data.plans.every(p => p && typeof p.id === 'string' && p.id.length > 0 && p.id.length <= 128 &&
      validDate(p.date) && types.includes(p.type) &&
      Number.isInteger(p.duration) && p.duration > 0 && p.duration <= 1440) &&
      new Set(data.plans.map(p => p.id)).size === data.plans.length &&
      (data.challenge === null || (Number.isInteger(data.challenge) && data.challenge >= 1 && data.challenge <= 7)) &&
      typeof data.reminder === 'boolean';
  }
  function readPrefs() {
    try {
      const raw = localStorage.getItem(prefsKey);
      if (!raw) prefs = { plans: [], challenge: null, reminder: false };
      if (raw) {
        const data = JSON.parse(raw);
        if (!validPrefs(data)) throw new Error();
        prefs = data;
      }
      prefsRaw = raw;
      prefsReadable = true;
    } catch {
      prefsReadable = false;
      message('Planning preferences could not be read. Existing data has been left untouched.');
    }
  }
  async function savePrefs(next) {
    if (!prefsReadable) return false;
    if (!navigator.locks?.request) {
      message('Saving planner preferences requires browser lock support. Open FITSTREAK on localhost or HTTPS.');
      return false;
    }
    const expected = prefsRaw;
    try {
      const saved = await navigator.locks.request(prefsKey, () => {
        if (localStorage.getItem(prefsKey) !== expected) return false;
        localStorage.setItem(prefsKey, JSON.stringify(next));
        return true;
      });
      readPrefs();
      renderProduct();
      if (!saved) { message('Preferences changed in another tab. Review them and try again.'); return false; }
      message('Preferences saved.');
      return true;
    } catch {
      message('Preferences could not be saved. Check browser storage availability.');
      return false;
    }
  }
  function summary(entries) {
    const mix = new Map();
    for (const entry of entries) mix.set(entry.type, (mix.get(entry.type) || 0) + entry.duration);
    return { count: entries.length, minutes: entries.reduce((sum, e) => sum + e.duration, 0),
      days: new Set(entries.map(e => e.date)).size, mix };
  }
  function periods() {
    const { entries, goal } = app.snapshot();
    const today = app.today(), start = app.daysAgo(6);
    return { entries, goal, today, week: summary(entries.filter(e => e.date >= start && e.date <= today)),
      month: summary(entries.filter(e => e.date.slice(0, 7) === today.slice(0, 7) && e.date <= today)) };
  }
  function recentRun(entries, today) {
    const dates = new Set(entries.map(e => e.date));
    let offset = dates.has(today) ? 0 : 1, run = 0;
    while (dates.has(app.daysAgo(offset))) { run++; offset++; }
    return run;
  }
  function renderInsights() {
    const { entries, month, today } = periods();
    const run = recentRun(entries, today);
    const milestones = [];
    if (entries.length) milestones.push('First activity recorded');
    if (new Set(entries.map(e => e.date)).size >= 5) milestones.push('Movement recorded on five days');
    if (entries.length >= 10) milestones.push('Ten activities recorded');
    const box = $('insight-content');
    box.replaceChildren(
      el('p', 'This month · ' + month.minutes + ' min across ' + month.days + ' active days · ' + month.count + ' activities'),
      el('p', 'Recent consecutive recorded days · ' + run + (run === 1 ? ' day' : ' days')),
      el('p', milestones.length ? 'Milestones · ' + milestones.join(' · ') : 'Milestones will appear as you record activities.', 'panel-context')
    );
    for (const [type, minutes] of [...month.mix].sort((a, b) => b[1] - a[1])) {
      const row = el('div', '', 'mix-row');
      const label = el('div', '', 'mix-label');
      label.append(el('strong', type), el('span', minutes + ' min'));
      const track = el('div', '', 'mix-track'), fill = el('div', '', 'mix-fill');
      fill.style.width = (minutes / month.minutes * 100) + '%';
      track.append(fill); row.append(label, track); box.append(row);
    }
  }
  let chat = [];
  try {
    const saved = JSON.parse(sessionStorage.getItem(chatKey) || '[]');
    if (Array.isArray(saved)) chat = saved.filter(m => m && ['You', 'Local coach'].includes(m.role) && typeof m.text === 'string').slice(-50);
  } catch { /* Conversation remains in memory for this tab. */ }
  function saveChat() {
    try { sessionStorage.setItem(chatKey, JSON.stringify(chat.slice(-50))); } catch { /* In-memory conversation remains available. */ }
  }
  async function integrationRequest(path, body) {
    const response = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    if (!response.ok) throw new Error('Integration request failed.');
    return response.json();
  }
  async function refreshIntegrations() {
    try {
      const status = await integrationRequest('/api/integrations/status');
      const mcp = status.mcp;
      const configured = mcp.status === 'configured';
      const connected = mcp.connected;
      const permissions = new Set(mcp.permissions);
      $('integration-status').textContent =
        'MCP adapter · ' + (configured ? (connected ? 'connected' : 'configured, not connected') : 'not configured') +
        ' · Health Connect planned · Calendar planned · Manual tracking available';
      $('mcp-connect').disabled = !configured || connected;
      $('mcp-disconnect').disabled = !configured || (!connected && !permissions.size);
      for (const [id, permission] of [
        ['mcp-health-summary', 'health.activity_summary'],
        ['mcp-health-steps', 'health.steps'],
        ['mcp-health-exercise', 'health.exercise_sessions']
      ]) {
        const button = $(id);
        button.disabled = !configured || permissions.has(permission);
        button.textContent = permissions.has(permission) ? 'Permission allowed' : 'Allow ' + (
          permission === 'health.activity_summary' ? 'activity summary' :
          permission === 'health.steps' ? 'steps' : 'exercise sessions');
      }
      $('mcp-revoke-all').disabled = !permissions.size;
    } catch {
      $('integration-status').textContent = 'Integration status unavailable. Manual FITSTREAK tracking remains available.';
      for (const id of ['mcp-connect', 'mcp-disconnect', 'mcp-health-summary', 'mcp-health-steps', 'mcp-health-exercise', 'mcp-revoke-all']) {
        $(id).disabled = true;
      }
    }
  }
  async function setIntegrationPermission(permission) {
    try {
      await integrationRequest('/api/integrations/consent', { permission });
      message('Integration permission granted.');
      await refreshIntegrations();
    } catch {
      message('Integration permission could not be granted.');
    }
  }
  async function revokeIntegrationPermissions() {
    try {
      const status = await integrationRequest('/api/integrations/status');
      for (const permission of status.mcp.permissions) {
        await integrationRequest('/api/integrations/revoke', { permission });
      }
      message('MCP permissions revoked.');
      await refreshIntegrations();
    } catch {
      message('MCP permissions could not be revoked.');
    }
  }
  for (const [id, permission] of [
    ['mcp-health-summary', 'health.activity_summary'],
    ['mcp-health-steps', 'health.steps'],
    ['mcp-health-exercise', 'health.exercise_sessions']
  ]) $(id).addEventListener('click', () => setIntegrationPermission(permission));
  $('mcp-connect').addEventListener('click', async () => {
    try {
      await integrationRequest('/api/integrations/connect', {});
      message('Configured MCP server connected.');
      await refreshIntegrations();
    } catch {
      message('MCP server could not be connected.');
    }
  });
  $('mcp-disconnect').addEventListener('click', async () => {
    try {
      await integrationRequest('/api/integrations/disconnect', {});
      message('MCP disconnected and permissions revoked.');
      await refreshIntegrations();
    } catch {
      message('MCP could not be disconnected.');
    }
  });
  $('mcp-revoke-all').addEventListener('click', revokeIntegrationPermissions);
  function renderChat() {
    const box = $('coach-messages');
    box.replaceChildren();
    if (!chat.length) box.append(el('p', 'Ask about your recorded week, monthly progress, goals or planning.', 'panel-context'));
    for (const item of chat) {
      const bubble = el('div', '', item.role === 'You' ? 'chat-message from-you' : 'chat-message');
      bubble.append(el('strong', item.role), el('p', item.text));
      box.append(bubble);
    }
    box.scrollTop = box.scrollHeight;
  }
  let coachBusy = false;
  function appendChat(role, text) {
    chat.push({ role, text });
    chat = chat.slice(-50);
    saveChat();
    renderChat();
  }
  async function readCoachStream(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    const maxContentLength = 5000;
    let final = null;
    const bubble = el('div', '', 'chat-message');
    bubble.append(el('strong', 'Coach'), el('p', ''));
    $('coach-messages').append(bubble);
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const event = JSON.parse(line.slice(6));
        if (event.type === 'chunk') {
          content += event.text;
          if (content.length > maxContentLength) throw new Error('The coach response was too long.');
          bubble.children[1].textContent = content;
          $('coach-messages').scrollTop = $('coach-messages').scrollHeight;
        } else if (event.type === 'done') final = event;
      }
    }
    if (!final) throw new Error('The coach response ended before completion.');
    return { content, draft: final.draft, mode: final.mode, model: final.model };
  }
  async function send(text) {
    text = text.trim().slice(0, 500);
    if (!text || coachBusy) return;
    coachBusy = true;
    const submit = $('coach-form').querySelector('button.primary');
    const input = $('coach-input');
    submit.disabled = true;
    input.disabled = true;
    appendChat('You', text);
    const loading = el('div', '', 'chat-message');
    loading.append(el('strong', 'Coach'), el('p', 'Thinking…'));
    $('coach-messages').append(loading);
    const preview = $('coach-preview');
    preview.replaceChildren();
    preview.hidden = true;
    try {
      const context = app.snapshot();
      const response = await fetch('/api/coach', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify({
          stream: true,
          context: { ...context, today: app.today() },
          messages: chat.slice(-20).map(item => ({
            role: item.role === 'You' ? 'user' : 'assistant',
            content: item.text
          }))
        })
      });
      if (!response.ok) {
        let detail = 'The coach service is unavailable.';
        try { detail = (await response.json()).error || detail; } catch { /* Keep the safe generic error. */ }
        throw new Error(detail);
      }
      loading.remove?.();
      const result = await readCoachStream(response);
      const label = result.mode === 'provider' ? 'AI coach' : result.mode === 'calculated' ? 'Activity summary' : result.mode === 'guidance' ? 'Coach guidance' : 'Development demo';
      appendChat(label, result.content);
      if (result.draft) {
        const d = result.draft;
        preview.append(el('span', 'Preview · ' + d.type + ', ' + d.date + ', ' + d.duration + ' min, energy ' + d.energy),
          button('Review and save', () => { if (app.openDraft(d)) preview.hidden = true; }),
          button('Dismiss', () => { preview.hidden = true; }));
        preview.hidden = false;
      }
      message(result.mode === 'provider' ? 'AI coach ready · ' + result.model : result.mode === 'calculated' ? 'Calculated from your activity log' : result.mode === 'guidance' ? 'FITSTREAK guidance · model response unavailable for this topic' : 'Development demo · deterministic responses only');
    } catch (error) {
      loading.remove?.();
      appendChat('Coach error', error.message || 'The coach request failed.');
      message('Coach unavailable. Your existing activity data was not changed.');
    } finally {
      coachBusy = false;
      submit.disabled = false;
      input.disabled = false;
      input.focus?.();
    }
  }
  $('coach-form').addEventListener('submit', async event => {
    event.preventDefault();
    const text = $('coach-input').value;
    $('coach-input').value = '';
    await send(text);
  });
  for (const prompt of ['Summarize my week', 'How is my month?', 'Explain my goal', 'Suggest activity ideas']) {
    $('coach-prompts').append(button(prompt, () => send(prompt)));
  }
  $('clear-chat').addEventListener('click', () => {
    if (!window.confirm('Clear this tab’s conversation?')) return;
    chat = []; saveChat(); renderChat(); $('coach-preview').hidden = true;
  });
  for (const type of types) {
    const option = el('option', type); option.value = type; $('plan-type').append(option);
  }
  function renderPlans() {
    const box = $('plan-list'); box.replaceChildren();
    const plans = [...prefs.plans].sort((a, b) => a.date.localeCompare(b.date));
    const calendar = $('plan-calendar');
    calendar.replaceChildren();
    for (let i = 0; i < 7; i++) {
      const date = app.daysAgo(-i);
      const day = el('div', '', 'plan-day');
      day.append(el('strong', date.slice(5)), el('span', plans.filter(p => p.date === date).length + ' plans'));
      calendar.append(day);
    }
    if (!plans.length) box.append(el('p', 'No planned sessions yet.', 'panel-context'));
    for (const plan of plans) {
      const row = el('div', '', 'notice conflict-notice');
      row.append(el('span', plan.date + ' · ' + plan.type + ' · ' + plan.duration + ' min'),
        button('Log session', () => app.openDraft({ date: plan.date, type: plan.type, duration: plan.duration, energy: 3 })),
        button('Cancel plan', () => {
          if (window.confirm('Cancel this plan?')) savePrefs({ ...prefs, plans: prefs.plans.filter(p => p.id !== plan.id) });
        }));
      if (plan.date > app.today()) row.children[1].disabled = true;
      box.append(row);
    }
    const { week } = periods();
    $('challenge-progress').textContent = prefs.challenge ? week.days + ' of ' + prefs.challenge + ' chosen active days recorded in the last seven days.' : 'No challenge selected.';
  }
  $('plan-form').addEventListener('submit', async event => {
    event.preventDefault();
    const date = $('plan-date').value, type = $('plan-type').value, duration = Number($('plan-minutes').value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < app.today() || !types.includes(type) || !Number.isInteger(duration) || duration < 1 || duration > 1440) {
      message('Choose today or a future date and 1–1,440 whole minutes.');
      return;
    }
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
    if (await savePrefs({ ...prefs, plans: [...prefs.plans, { id, date, type, duration }] })) $('plan-minutes').value = '';
  });
  $('challenge-form').addEventListener('submit', event => {
    event.preventDefault();
    const days = Number($('challenge-days').value);
    if (days >= 1 && days <= 7) savePrefs({ ...prefs, challenge: days });
  });
  $('reminder-form').addEventListener('submit', event => {
    event.preventDefault(); savePrefs({ ...prefs, reminder: $('reminder-enabled').checked });
  });
  function download(name, contents, type) {
    const url = URL.createObjectURL(new Blob([contents], { type }));
    const link = document.createElement('a'); link.href = url; link.download = name;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function csvCell(value) {
    let text = String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }
  $('export-csv').addEventListener('click', () => {
    const rows = [['date', 'type', 'minutes', 'energy'], ...app.snapshot().entries
      .filter(entry => app.validEntry(entry))
      .map(e => [e.date, e.type, e.duration, e.energy])];
    download('fitstreak-activities.csv', rows.map(row => row.map(csvCell).join(',')).join('\n'), 'text/csv');
  });
  $('export-json').addEventListener('click', () => download('fitstreak-backup.json', JSON.stringify({ version: 1, ...app.snapshot(), preferences: prefs }, null, 2), 'application/json'));
  $('restore-form').addEventListener('submit', async event => {
    event.preventDefault();
    const file = $('restore-file').files[0], preview = $('restore-preview');
    preview.replaceChildren(); preview.hidden = false;
    try {
      if (!file || file.size > 5000000) throw new Error();
      const data = JSON.parse(await file.text());
      if (data.version !== 1 || !Array.isArray(data.entries) || data.entries.length > 5000 ||
          !data.entries.every(e => app.validEntry(e)) ||
          !Number.isInteger(data.goal) || data.goal < 1 || data.goal > 10080) throw new Error();
      const ids = new Set();
      if (data.entries.some(e => ids.has(e.id) || !ids.add(e.id))) throw new Error();
      const existing = new Set(app.snapshot().entries.map(e => e.id));
      const incoming = data.entries.filter(e => !existing.has(e.id));
      preview.append(el('span', incoming.length + ' new activities. Existing IDs will be skipped. Goal in backup: ' + data.goal + ' min.'),
        button('Import new activities', async () => {
          const saved = await app.importEntries(incoming);
          preview.replaceChildren(el('span', saved ? 'Import recorded. Review any conflict notices above.' :
            'Import could not be confirmed. Check storage before retrying.'));
        }),
        button('Use backup goal', async () => {
          if (await app.setGoal(data.goal)) preview.replaceChildren(el('span', 'Goal change recorded.'));
        }),
        button('Cancel', () => { preview.hidden = true; preview.replaceChildren(); }));
      if (data.preferences && validPrefs(data.preferences)) {
        preview.append(button('Merge backup plans and preferences', async () => {
          const existingIds = new Set(prefs.plans.map(p => p.id));
          const plans = [...prefs.plans, ...data.preferences.plans.filter(p => !existingIds.has(p.id))];
          if (await savePrefs({ ...data.preferences, plans })) preview.replaceChildren(el('span', 'Plans merged and preferences applied.'));
        }));
      }
    } catch { preview.append(el('span', 'This backup could not be read. Choose a valid FITSTREAK JSON backup under 5 MB.')); }
  });
  function renderProduct() {
    renderInsights(); renderPlans();
    $('reminder-enabled').checked = Boolean(prefs.reminder);
    if (prefs.challenge) $('challenge-days').value = prefs.challenge;
    let bytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('fitstreak.')) bytes += 2 * (key.length + (localStorage.getItem(key) || '').length);
      }
      $('storage-usage').textContent = 'Estimated FITSTREAK local data · ' + Math.ceil(bytes / 1024) + ' KB';
    } catch { $('storage-usage').textContent = 'Storage usage is unavailable.'; }
    $('reminder-banner').hidden = !prefs.reminder;
  }
  window.addEventListener('fitstreak:updated', renderProduct);
  window.addEventListener('storage', event => { if (event.key === prefsKey) { readPrefs(); renderProduct(); } });
  readPrefs(); renderChat(); renderProduct(); refreshIntegrations();
})();
