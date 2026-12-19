(() => {
  'use strict';

  if (window.top !== window.self) {
    document.documentElement.hidden = true;
    window.location.replace('about:blank');
    return;
  }
  function isSharedGitHubPagesHostname(hostname) {
    return typeof hostname === 'string' && hostname.endsWith('.github.io');
  }
  if (isSharedGitHubPagesHostname(location.hostname)) {
    document.documentElement.hidden = true;
    document.body.textContent = 'FITSTREAK must be served from a dedicated custom domain. Shared GitHub Pages origins can expose LocalStorage to other projects.';
    return;
  }

  const TYPES = ['Walking', 'Running', 'Cycling', 'Strength', 'Yoga', 'Swimming', 'Other'];
  const TYPE_ICONS = { Walking: 'walk', Running: 'run', Cycling: 'bike', Strength: 'strength', Yoga: 'spark', Swimming: 'activity', Other: 'activity' };
  const $ = id => document.getElementById(id);
  const icon = name => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-' + name);
    svg.setAttribute('aria-hidden', 'true');
    svg.append(use);
    return svg;
  };
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  // Calendar strings are built from local components. Noon avoids midnight DST edges.
  function dateKey(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }
  function parseDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split('-').map(Number);
    if (year < 1900 || year > 9999) return null;
    const date = new Date(year, month - 1, day, 12);
    return dateKey(date) === value ? date : null;
  }
  function daysAgo(count, now = new Date()) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
    date.setDate(date.getDate() - count);
    return dateKey(date);
  }
  function formatDate(key, options = { month: 'short', day: 'numeric', year: 'numeric' }) {
    const date = parseDate(key);
    return date ? date.toLocaleDateString(undefined, options) : key;
  }
  function validEntry(entry, today = daysAgo(0)) {
    return entry && typeof entry.id === 'string' && entry.id.length > 0 && entry.id.length <= 128 &&
      !!parseDate(entry.date) && entry.date <= today && TYPES.includes(entry.type) &&
      Number.isInteger(entry.duration) && entry.duration > 0 && entry.duration <= 1440 &&
      Number.isInteger(entry.energy) && entry.energy >= 1 && entry.energy <= 5;
  }
  function validGoal(goal) { return Number.isInteger(goal) && goal >= 1 && goal <= 10080; }
  const storage = {
    get length() { return localStorage.length; },
    key: i => localStorage.key(i),
    getItem: key => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value)
  };
  const store = createFitstreakStore(storage, validEntry, validGoal, globalThis.navigator?.locks);
  let state = { entries: [], goal: 150 };
  let conflicts = new Map();
  let storageProblem = '';
  let saving = false;
  let editBaseline = null;
  let deleteBaseline = null;
  let goalBaseline = 150;
  let historyPage = 0;
  const PAGE_SIZE = 50;
  function refreshStorage() {
    try {
      const result = store.read();
      state = result.state;
      conflicts = result.conflicts;
      storageProblem = '';
      return true;
    } catch {
      storageProblem = 'Saved data could not be read. Existing storage has been left untouched. Check browser storage availability or recover the saved workspace before making changes.';
      return false;
    }
  }
  refreshStorage();
  let editingId = null;
  let draftId = null;
  let deletingId = null;
  let toastTimer;
  function toast(message) {
    $('toast').textContent = message;
    $('toast').classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 3500);
  }
  async function saveChange(request) {
    if (saving) return false;
    saving = true;
    try {
      const result = await store.commit(request);
      state = result.state;
      conflicts = result.conflicts;
      storageProblem = '';
      render();
      if (result.conflicted) toast('Concurrent change saved for review. Choose a version in the notice above.');
      return true;
    } catch {
      storageProblem = 'The change could not be confirmed. Saved data was left in place. Check browser storage and refresh before retrying.';
      renderNotices();
      toast('Storage failed. Your form remains open where possible.');
      return false;
    } finally {
      saving = false;
    }
  }
  function renderNotices() {
    const container = $('storage-notices');
    container.replaceChildren();
    if (storageProblem) container.append(element('div', 'notice', storageProblem));
    for (const change of conflicts.values()) {
      const box = element('div', 'notice conflict-notice');
      const description = change.kind === 'goal' ? 'Weekly goal: ' + change.value + ' min' :
        change.value ? change.value.type + ', ' + change.value.date + ', ' + change.value.duration + ' min, energy ' + change.value.energy :
          'Delete activity ' + change.target;
      box.append(element('span', '', 'Concurrent change needs review. Saved proposal — ' + description));
      const keep = element('button', 'secondary', 'Keep current');
      keep.addEventListener('click', async () => {
        if (await saveChange({ kind: 'dismiss', resolves: change.id })) toast('Current version kept.');
      });
      const apply = element('button', 'secondary', change.kind === 'entry' && change.value === null ? 'Apply deletion' : 'Apply proposal');
      apply.addEventListener('click', async () => {
        if (change.kind === 'entry' && change.value === null && !window.confirm('Apply the saved deletion?')) return;
        const before = change.kind === 'goal' ? state.goal : state.entries.find(entry => entry.id === change.target) || null;
        await saveChange({ kind: change.kind, target: change.target, before, value: change.value, resolves: change.id });
      });
      box.append(keep, apply);
      container.append(box);
    }
  }
  function sortedEntries(entries = state.entries) {
    return entries.map((entry, index) => ({ entry, index }))
      .sort((a, b) => b.entry.date.localeCompare(a.entry.date) || b.index - a.index)
      .map(item => item.entry);
  }
  function weeklySummary(entries, goal, now = new Date()) {
    const days = Array.from({ length: 7 }, (_, i) => daysAgo(6 - i, now));
    const daily = new Map(days.map(day => [day, 0]));
    const mix = new Map();
    let minutes = 0;
    let count = 0;
    for (const entry of entries) {
      if (!daily.has(entry.date)) continue;
      daily.set(entry.date, daily.get(entry.date) + entry.duration);
      mix.set(entry.type, (mix.get(entry.type) || 0) + entry.duration);
      minutes += entry.duration;
      count++;
    }
    const activeDays = [...daily.values()].filter(Boolean).length;
    const remaining = Math.max(0, goal - minutes);
    const recentThree = days.slice(-3);
    // Require a prior recorded day before the three-day gap.
    const hasEarlierEntry = entries.some(entry => entry.date < recentThree[0]);
    const quietGap = hasEarlierEntry && recentThree.every(day => daily.get(day) === 0);
    return { days, daily, mix, minutes, count, activeDays, remaining, quietGap };
  }
  function emptyState(title, description, action) {
    const box = element('div', 'empty');
    const badge = element('div', 'activity-icon');
    badge.append(icon('activity'));
    const copy = element('div');
    copy.append(element('strong', '', title), element('p', '', description));
    if (action) {
      const button = element('button', 'text-button', 'Add your first activity');
      button.type = 'button';
      button.addEventListener('click', () => openActivity());
      copy.append(button);
    }
    box.append(badge, copy);
    return box;
  }
  function actionButton(name, label, handler) {
    const button = element('button', 'icon-button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.append(icon(name));
    button.addEventListener('click', handler);
    return button;
  }
  function activityRow(entry) {
    const row = element('div', 'activity-row');
    const badge = element('div', 'activity-icon');
    badge.append(icon(TYPE_ICONS[entry.type]));
    const info = element('div', 'activity-info');
    info.append(element('strong', '', entry.type), element('span', '', formatDate(entry.date) + ' · ' + entry.duration + ' min · Energy ' + entry.energy + '/5'));
    const actions = element('div', 'row-actions');
    actions.append(actionButton('edit', 'Edit ' + entry.type, () => openActivity(entry.id)),
      actionButton('trash', 'Delete ' + entry.type, () => {
        deletingId = entry.id;
        deleteBaseline = entry;
        $('delete-dialog').showModal();
      }));
    row.append(badge, info, actions);
    return row;
  }
  function renderList(container, entries, filtered = false) {
    container.replaceChildren();
    if (!entries.length) {
      container.append(emptyState(filtered ? 'No matching activities' : 'Your log starts here',
        filtered ? 'Try adjusting or clearing your filters.' : 'Add a movement session to see it appear here.', !filtered));
      return;
    }
    entries.forEach(entry => container.append(activityRow(entry)));
  }
  function renderDashboard() {
    const summary = weeklySummary(state.entries, state.goal);
    const { days, daily, mix, minutes, count, activeDays, remaining, quietGap } = summary;
    const percent = Math.round(minutes / state.goal * 100);
    $('hero-total').replaceChildren(document.createTextNode(minutes + ' '), element('span', '', 'min'));
    $('hero-description').textContent = 'of your ' + state.goal + ' min weekly goal';
    $('percent').textContent = percent + '%';
    const fraction = Math.min(1, minutes / state.goal);
    $('goal-progress').style.width = (fraction * 100) + '%';
    $('ring-fill').style.strokeDashoffset = String(307.876 * (1 - fraction));
    $('remaining').textContent = remaining ? remaining + ' min remaining' : 'Weekly goal reached';
    $('metric-minutes').textContent = minutes + ' min';
    $('metric-days').replaceChildren(document.createTextNode(activeDays + ' '), element('small', '', '/ 7 days'));
    $('metric-count').textContent = count;
    const alerts = $('alerts');
    alerts.replaceChildren();
    function notice(message) {
      const item = element('div', 'notice');
      item.append(icon('spark'), element('span', '', message));
      alerts.append(item);
    }
    if (quietGap) notice('No activity was recorded on the last three calendar days. Take movement at your own pace.');
    if (minutes > 0 && remaining > 0) notice(remaining + ' minutes remain toward your rolling weekly goal.');
    const chart = $('bar-chart');
    chart.replaceChildren();
    const max = Math.max(1, ...daily.values());
    chart.setAttribute('aria-label', days.map(day => formatDate(day, { weekday: 'short', month: 'short', day: 'numeric' }) + ': ' + daily.get(day) + ' minutes').join('; '));
    days.forEach((day, index) => {
      const column = element('div', 'bar-column');
      const area = element('div', 'bar-area');
      const bar = element('div', 'bar' + (index === 6 ? ' today' : ''));
      bar.style.height = Math.max(3, daily.get(day) / max * 100) + '%';
      area.append(bar);
      column.append(element('span', 'bar-value', daily.get(day) + 'm'), area,
        element('span', 'bar-day' + (index === 6 ? ' today' : ''), index === 6 ? 'Today' : formatDate(day, { weekday: 'short' })));
      chart.append(column);
    });
    const mixContent = $('mix-content');
    mixContent.replaceChildren();
    if (!minutes) mixContent.append(element('p', 'mix-empty', 'Your activity breakdown will appear here as you log movement.'));
    [...mix.entries()].sort((a, b) => b[1] - a[1]).forEach(([type, value]) => {
      const row = element('div', 'mix-row');
      const label = element('div', 'mix-label');
      label.append(element('strong', '', type), element('span', '', value + ' min'));
      const track = element('div', 'mix-track');
      const fill = element('div', 'mix-fill');
      fill.style.width = (value / minutes * 100) + '%';
      track.append(fill);
      row.append(label, track);
      mixContent.append(row);
    });
    renderList($('recent-list'), historySorted().slice(0, 4));
    if (!state.entries.length) {
      const sampleButton = element('button', 'text-button sample-button', 'Load fictional sample data');
      sampleButton.type = 'button';
      sampleButton.addEventListener('click', loadSample);
      $('recent-list').append(sampleButton);
    }
  }
  async function loadSample() {
    if (state.entries.length || saving) return;
    const samples = [
      [0, 'Walking', 25, 3], [1, 'Cycling', 35, 4], [2, 'Yoga', 20, 3],
      [3, 'Walking', 30, 4], [4, 'Strength', 25, 3], [6, 'Walking', 20, 2]
    ];
    const entries = samples.map(([offset, type, duration, energy], index) => ({
      id: 'sample-' + Date.now() + '-' + index, date: daysAgo(offset), type, duration, energy
    }));
    for (const entry of entries) {
      if (!await saveChange({ kind: 'entry', target: entry.id, before: null, value: entry })) return;
    }
    toast('Fictional sample activities added.');
  }
  let sortedSource = null;
  let sortedCache = [];
  function historySorted() {
    if (sortedSource !== state.entries) {
      sortedSource = state.entries;
      sortedCache = sortedEntries();
    }
    return sortedCache;
  }
  function renderHistory() {
    const query = $('search').value.trim().toLowerCase();
    const type = $('type-filter').value;
    const from = $('date-from').value;
    const to = $('date-to').value;
    const filtered = Boolean(query || type || from || to);
    const dateLabels = new Map();
    function searchableDate(date) {
      if (!dateLabels.has(date)) dateLabels.set(date, formatDate(date).toLowerCase());
      return dateLabels.get(date);
    }
    const entries = historySorted().filter(entry =>
      (!query || (entry.type + ' ' + entry.date).toLowerCase().includes(query) || searchableDate(entry.date).includes(query)) &&
      (!type || entry.type === type) && (!from || entry.date >= from) && (!to || entry.date <= to));
    const pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
    historyPage = Math.min(historyPage, pages - 1);
    const start = historyPage * PAGE_SIZE;
    renderList($('history-list'), entries.slice(start, start + PAGE_SIZE), filtered);
    $('pagination').hidden = pages <= 1;
    $('page-label').textContent = 'Page ' + (historyPage + 1) + ' of ' + pages + ' · ' + entries.length + ' entries';
    $('previous-page').disabled = historyPage === 0;
    $('next-page').disabled = historyPage >= pages - 1;
  }
  let goalDirty = false;
  function render() {
    $('today-label').textContent = formatDate(daysAgo(0), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    renderDashboard();
    renderHistory();
    renderNotices();
    if (!goalDirty) { $('goal-input').value = state.goal; goalBaseline = state.goal; }
    window.dispatchEvent?.(new Event('fitstreak:updated'));
  }
  function navigate() {
    const requested = location.hash.slice(1);
    const titles = { dashboard: 'Dashboard', history: 'Activity history', goal: 'Weekly goal',
      coach: 'Activity coach', planner: 'Planner', settings: 'Settings & data', premium: 'Plans & features' };
    const view = Object.hasOwn(titles, requested) ? requested : 'dashboard';
    const title = titles[view];
    document.querySelectorAll('.view').forEach(section => { section.hidden = section.id !== view + '-view'; });
    document.querySelectorAll('[data-view]').forEach(link => {
      if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    $('crumb').textContent = title;
    $('page-title').textContent = title;
    $('page-subtitle').textContent = view === 'dashboard' ? 'Small movements. Big consistency.' :
      ({ history: 'Review and manage your movement log.', goal: 'Set a goal that works for you.',
        coach: 'Explore your recorded movement with a local coach.', planner: 'Plan movement at your own pace.',
        settings: 'Manage your preferences and local data.', premium: 'Explore the features in your workspace.' })[view];
  }
  function openActivity(id = null) {
    if (saving) return;
    editingId = id;
    draftId = id || (globalThis.crypto?.randomUUID?.() ||
      Date.now().toString(36) + Math.random().toString(36).slice(2));
    $('entry-error').textContent = '';
    const entry = state.entries.find(item => item.id === id);
    editBaseline = entry || null;
    $('activity-form').reset();
    $('dialog-title').textContent = entry ? 'Edit activity' : 'Add activity';
    $('save-entry').textContent = entry ? 'Save changes' : 'Save activity';
    $('entry-date').max = daysAgo(0);
    $('entry-date').min = '1900-01-01';
    $('entry-date').value = entry ? entry.date : daysAgo(0);
    $('entry-type').value = entry ? entry.type : TYPES[0];
    $('entry-duration').value = entry ? entry.duration : '';
    $('energy-' + (entry ? entry.energy : 3)).checked = true;
    $('activity-dialog').showModal();
  }
  window.fitstreakApp = {
    snapshot: () => JSON.parse(JSON.stringify(state)),
    setGoal: async (value, before) => {
      if (!validGoal(value)) return false;
      const saved = await saveChange({ kind: 'goal', before, value });
      if (saved && state.goal === value) {
        if (!goalDirty) {
          $('goal-input').value = state.goal;
          goalBaseline = state.goal;
        }
        return true;
      }
      return false;
    },
    today: () => daysAgo(0),
    daysAgo: count => daysAgo(count),
    validEntry: entry => Boolean(validEntry(entry)),
    openDraft: draft => {
      if (!validEntry({ ...draft, id: 'preview' }) || saving) return false;
      openActivity();
      $('entry-date').value = draft.date;
      $('entry-type').value = draft.type;
      $('entry-duration').value = draft.duration;
      $('energy-' + draft.energy).checked = true;
      return true;
    },
    importEntry: async entry => {
      if (!validEntry(entry) || state.entries.some(item => item.id === entry.id)) return false;
      if (!await saveChange({ kind: 'entry', target: entry.id, before: null, value: entry })) return false;
      return state.entries.some(item => item.id === entry.id);
    },
    importEntries: async entries => {
      if (!Array.isArray(entries) || !entries.every(entry => validEntry(entry)) ||
          new Set(entries.map(entry => entry.id)).size !== entries.length) return false;
      return saveChange({ kind: 'batch', entries });
    },
    setGoal: async goal => {
      if (!validGoal(goal)) return false;
      return saveChange({ kind: 'goal', before: state.goal, value: goal });
    }
  };
  TYPES.forEach(type => {
    for (const id of ['entry-type', 'type-filter']) {
      const option = element('option', '', type);
      option.value = type;
      $(id).append(option);
    }
  });
  for (let i = 1; i <= 5; i++) {
    const label = element('label');
    const input = element('input');
    input.type = 'radio';
    input.name = 'energy';
    input.id = 'energy-' + i;
    input.value = i;
    input.required = true;
    label.append(input, element('span', '', String(i)));
    $('energy-options').append(label);
  }
  $('add-activity').addEventListener('click', () => openActivity());
  for (const id of ['close-dialog', 'cancel-dialog']) $(id).addEventListener('click', () => $('activity-dialog').close());
  $('activity-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || !$('activity-dialog').open) return;
    const entry = {
      ...(editBaseline || {}),
      id: draftId,
      date: $('entry-date').value, type: $('entry-type').value,
      duration: Number($('entry-duration').value), energy: Number(document.querySelector('input[name="energy"]:checked')?.value)
    };
    if (!validEntry(entry)) {
      $('entry-error').textContent = 'Choose a date through today, an activity type, 1–1,440 whole minutes and an energy rating from 1–5.';
      return;
    }
    const saved = await saveChange({ kind: 'entry', target: entry.id, before: editBaseline, value: entry });
    if (!saved) {
      $('entry-error').textContent = 'The activity could not be confirmed. Check storage and refresh before retrying.';
      return;
    }
    $('activity-dialog').close();
    toast(editingId ? 'Activity change recorded.' : 'Activity saved.');
  });
  $('cancel-delete').addEventListener('click', () => $('delete-dialog').close());
  $('confirm-delete').addEventListener('click', async () => {
    const saved = await saveChange({ kind: 'entry', target: deletingId, before: deleteBaseline, value: null });
    if (!saved) return;
    $('delete-dialog').close();
    deletingId = null;
    toast('Deletion recorded.');
  });
  $('edit-goal').addEventListener('click', () => { location.hash = 'goal'; });
  $('goal-input').addEventListener('input', () => { goalDirty = true; });
  $('goal-form').addEventListener('submit', async event => {
    event.preventDefault();
    const goal = Number($('goal-input').value);
    if (!validGoal(goal)) return;
    const saved = await saveChange({ kind: 'goal', before: goalBaseline, value: goal });
    if (saved) {
      goalDirty = false;
      $('goal-input').value = state.goal;
      goalBaseline = state.goal;
      toast('Weekly goal change recorded.');
    }
  });
  ['search', 'type-filter', 'date-from', 'date-to'].forEach(id => $(id).addEventListener('input', () => { historyPage = 0; renderHistory(); }));
  $('previous-page').addEventListener('click', () => { historyPage = Math.max(0, historyPage - 1); renderHistory(); });
  $('next-page').addEventListener('click', () => { historyPage++; renderHistory(); });
  $('clear-filters').addEventListener('click', () => {
    ['search', 'type-filter', 'date-from', 'date-to'].forEach(id => { $(id).value = ''; });
    historyPage = 0;
    renderHistory();
  });
  window.addEventListener('hashchange', navigate);
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === store.baseKey || event.key?.startsWith(store.prefix)) {
      if (refreshStorage()) render();
      else renderNotices();
    }
  });
  // Refresh calendar-dependent values when a suspended tab returns or midnight passes.
  let lastToday = daysAgo(0);
  function refreshDate() {
    const today = daysAgo(0);
    if (today !== lastToday) { lastToday = today; render(); }
  }
  window.addEventListener('focus', refreshDate);
  document.addEventListener('visibilitychange', refreshDate);
  setInterval(refreshDate, 60000);
  render();
  navigate();
})();
