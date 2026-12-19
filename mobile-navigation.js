// Compact navigation for narrow screens.
(() => {
  'use strict';
  const trigger = document.getElementById('mobile-more');
  const menu = document.getElementById('mobile-menu');
  if (!trigger || !menu || typeof menu.showModal !== 'function') return;
  let focusPage = false;
  function updateCurrent() {
    let selected = false;
    menu.querySelectorAll('a').forEach(link => {
      const current = link.getAttribute('href') === location.hash;
      if (current) { link.setAttribute('aria-current', 'page'); selected = true; }
      else link.removeAttribute('aria-current');
    });
    if (selected) trigger.setAttribute('aria-current', 'page');
    else trigger.removeAttribute('aria-current');
  }
  trigger.addEventListener('click', () => {
    if (menu.open) return;
    menu.showModal();
    trigger.setAttribute('aria-expanded', 'true');
  });
  document.getElementById('close-mobile-menu').addEventListener('click', () => menu.close());
  menu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
    focusPage = true;
    menu.close();
  }));
  menu.addEventListener('close', () => {
    trigger.setAttribute('aria-expanded', 'false');
    if (focusPage) {
      focusPage = false;
      requestAnimationFrame(() => document.getElementById('page-title')?.focus({ preventScroll: true }));
    }
  });
  const desktop = window.matchMedia('(min-width: 761px)');
  desktop.addEventListener('change', event => { if (event.matches && menu.open) menu.close(); });
  window.addEventListener('hashchange', updateCurrent);
  updateCurrent();
})();
