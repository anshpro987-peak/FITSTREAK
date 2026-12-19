// Local workspace guide. No account or personal information is required.
(() => {
  'use strict';
  const app = window.fitstreakApp;
  const $ = id => document.getElementById(id);
  const dialog = $('welcome-dialog');
  if (!app || !dialog || typeof dialog.showModal !== 'function') return;
  const key = 'fitstreak.welcome.v1';
  let step = 0, baseline = 150, busy = false;
  const remember = () => {
    try { localStorage.setItem(key, 'seen'); } catch { /* Guide remains usable without storage. */ }
  };
  function showStep(next) {
    step = next;
    $('welcome-intro').hidden = step !== 0;
    $('welcome-goal').hidden = step !== 1;
    dialog.setAttribute('aria-labelledby', step ? 'welcome-goal-title' : 'welcome-title');
    dialog.querySelectorAll('.welcome-steps li').forEach((item, index) => {
      if (index === step) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
      item.classList.toggle('is-complete', index < step);
    });
    $('welcome-back').textContent = step ? 'Back' : 'Skip for now';
    $('welcome-next').textContent = step ? 'Finish setup' : 'Continue';
    $('welcome-error').textContent = '';
    if (dialog.open && step) $('welcome-minutes').focus();
  }
  function open() {
    if (dialog.open) return;
    baseline = app.snapshot().goal;
    $('welcome-minutes').value = baseline;
    showStep(0);
    dialog.showModal();
  }
  function close() {
    if (busy) return;
    remember();
    dialog.close();
  }
  $('open-guide').addEventListener('click', open);
  $('close-welcome').addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  $('welcome-back').addEventListener('click', () => step ? showStep(0) : close());
  $('welcome-next').addEventListener('click', async () => {
    if (busy) return;
    if (!step) { showStep(1); return; }
    const input = $('welcome-minutes');
    const value = Number(input.value);
    if (!input.checkValidity() || !Number.isInteger(value)) {
      $('welcome-error').textContent = 'Enter a whole number from 1 to 10,080.';
      input.focus();
      return;
    }
    busy = true;
    $('welcome-next').disabled = true;
    $('welcome-back').disabled = true;
    try {
      const saved = value === baseline && app.snapshot().goal === baseline || await app.setGoal(value, baseline);
      if (!saved) {
        $('welcome-error').textContent = 'The goal could not be confirmed. Check the workspace notices and try again.';
        return;
      }
      remember();
      dialog.close();
    } catch {
      $('welcome-error').textContent = 'The goal could not be saved. Please try again.';
    } finally {
      busy = false;
      $('welcome-next').disabled = false;
      $('welcome-back').disabled = false;
    }
  });
  try {
    const state = app.snapshot();
    if (!localStorage.getItem(key) && state.entries.length === 0 && state.goal === 150 &&
        (!location.hash || location.hash === '#dashboard')) open();
  } catch { /* Avoid interrupting the workspace when storage is unavailable. */ }
})();
