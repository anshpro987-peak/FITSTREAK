// Keep the visual theme consistent between visits when browser storage is available.
(() => {
  'use strict';
  const dark = document.getElementById('theme-dark');
  const light = document.getElementById('theme-light');
  if (!dark || !light) return;
  const key = 'fitstreak.theme.v1';
  const meta = document.querySelector('meta[name="theme-color"]');
  function apply(theme) {
    const isLight = theme === 'light';
    light.checked = isLight;
    dark.checked = !isLight;
    if (meta) meta.content = isLight ? '#F2EBDD' : '#111111';
  }
  try { apply(localStorage.getItem(key)); } catch { apply('dark'); }
  function change(theme) {
    apply(theme);
    try { localStorage.setItem(key, theme); } catch { /* Theme still works in this tab. */ }
  }
  dark.addEventListener('change', () => { if (dark.checked) change('dark'); });
  light.addEventListener('change', () => { if (light.checked) change('light'); });
  window.addEventListener('storage', event => { if (event.key === key) apply(event.newValue); });
})();
