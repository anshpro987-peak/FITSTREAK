// Local-calendar month view. Dates are constructed in local time.
(() => {
  'use strict';
  const key = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
  const dateAt = (year, month, day) => new Date(year, month, day, 12);
  const fromKey = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [y, m, d] = value.split('-').map(Number);
    if (y < 1900 || y > 9999) return null;
    const date = dateAt(y, m - 1, d);
    return key(date) === value ? date : null;
  };
  const monthCells = date => {
    const year = date.getFullYear(), month = date.getMonth();
    const first = dateAt(year, month, 1);
    const count = dateAt(year, month + 1, 0).getDate();
    const cells = Array(first.getDay()).fill(null);
    for (let day = 1; day <= count; day++) cells.push(key(dateAt(year, month, day)));
    while (cells.length % 7) cells.push(null);
    return cells;
  };
  const shiftMonth = (date, offset) => {
    const first = dateAt(date.getFullYear(), date.getMonth() + offset, 1);
    const last = dateAt(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return dateAt(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), last));
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = { key, fromKey, monthCells, shiftMonth };
    return;
  }
  const app = window.fitstreakApp, $ = id => document.getElementById(id);
  if (!app || !$('month-days')) return;
  let selected = fromKey(app.today());
  if (!selected) return;
  const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
  const fullFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  for (let i = 0; i < 7; i++) {
    const label = document.createElement('span');
    label.textContent = weekdayFormat.format(dateAt(2024, 0, 7 + i));
    $('month-weekdays').append(label);
  }
  function render(focus = false, direction = 0) {
    const today = app.today(), chosen = key(selected);
    const entries = app.snapshot().entries;
    const counts = new Map();
    for (const entry of entries) counts.set(entry.date, (counts.get(entry.date) || 0) + 1);
    $('month-title').textContent = monthFormat.format(selected);
    $('month-prev').disabled = selected.getFullYear() === 1900 && selected.getMonth() === 0;
    $('month-next').disabled = selected.getFullYear() === 9999 && selected.getMonth() === 11;
    const grid = $('month-days');
    grid.replaceChildren();
    for (const day of monthCells(selected)) {
      if (!day) {
        const blank = document.createElement('span');
        blank.setAttribute('aria-hidden', 'true'); grid.append(blank); continue;
      }
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'month-day'; button.dataset.date = day;
      button.textContent = String(fromKey(day).getDate());
      button.setAttribute('aria-label', fullFormat.format(fromKey(day)) + ', ' + (counts.get(day) || 0) + ' recorded activities');
      button.setAttribute('aria-pressed', String(day === chosen));
      button.tabIndex = day === chosen ? 0 : -1;
      if (day === today) button.setAttribute('aria-current', 'date');
      if (counts.has(day)) button.dataset.recorded = 'true';
      button.addEventListener('click', () => { selected = fromKey(day); render(true); });
      button.addEventListener('keydown', event => {
        const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
          Home: -selected.getDay(), End: 6 - selected.getDay() };
        if (!(event.key in offsets)) return;
        event.preventDefault();
        const next = dateAt(selected.getFullYear(), selected.getMonth(), selected.getDate() + offsets[event.key]);
        if (fromKey(key(next))) { selected = next; render(true); }
      });
      grid.append(button);
    }
    const dayEntries = entries.filter(entry => entry.date === chosen);
    const minutes = dayEntries.reduce((sum, entry) => sum + entry.duration, 0);
    $('month-selection').textContent = fullFormat.format(selected);
    $('month-summary').textContent = dayEntries.length
      ? dayEntries.length + ' recorded · ' + minutes + ' min · ' + [...new Set(dayEntries.map(e => e.type))].join(', ')
      : 'No activity recorded on this date.';
    $('plan-selected').disabled = chosen < today;
    if (direction && grid.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      grid.animate([{ opacity: .65, transform: 'translateX(' + (direction * 8) + 'px)' },
        { opacity: 1, transform: 'translateX(0)' }], { duration: 180, easing: 'ease-out' });
    }
    if (focus) grid.querySelector('[aria-pressed="true"]')?.focus();
  }
  $('month-prev').addEventListener('click', () => {
    const next = shiftMonth(selected, -1);
    if (fromKey(key(next))) { selected = next; render(false, -1); }
  });
  $('month-next').addEventListener('click', () => {
    const next = shiftMonth(selected, 1);
    if (fromKey(key(next))) { selected = next; render(false, 1); }
  });
  const picker = $('month-picker');
  let pickerYear = selected.getFullYear();
  function renderPicker() {
    $('picker-year').textContent = String(pickerYear);
    $('picker-year-prev').disabled = pickerYear <= 1900;
    $('picker-year-next').disabled = pickerYear >= 9999;
    const months = $('picker-months');
    months.replaceChildren();
    const shortMonth = new Intl.DateTimeFormat(undefined, { month: 'short' });
    for (let month = 0; month < 12; month++) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = shortMonth.format(dateAt(pickerYear, month, 1));
      const current = pickerYear === selected.getFullYear() && month === selected.getMonth();
      button.setAttribute('aria-pressed', String(current));
      button.addEventListener('click', () => {
        const old = selected;
        const last = dateAt(pickerYear, month + 1, 0).getDate();
        selected = dateAt(pickerYear, month, Math.min(old.getDate(), last));
        const direction = Math.sign(selected.getTime() - old.getTime());
        picker.close(); render(false, direction);
      });
      months.append(button);
    }
  }
  $('month-picker-open').addEventListener('click', () => {
    pickerYear = selected.getFullYear(); renderPicker(); picker.showModal();
    $('picker-months').querySelector('[aria-pressed="true"]')?.focus();
  });
  $('close-month-picker').addEventListener('click', () => picker.close());
  $('picker-year-prev').addEventListener('click', () => { if (pickerYear > 1900) { pickerYear--; renderPicker(); } });
  $('picker-year-next').addEventListener('click', () => { if (pickerYear < 9999) { pickerYear++; renderPicker(); } });
  $('month-today').addEventListener('click', () => { selected = fromKey(app.today()); render(); });
  $('plan-selected').addEventListener('click', () => {
    if (key(selected) < app.today()) return;
    $('plan-date').value = key(selected);
    $('plan-type').focus();
  });
  window.addEventListener('fitstreak:updated', () => render());
  render();
})();
