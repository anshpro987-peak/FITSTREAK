// Local visual preferences only. No account or personal details are required.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog = $('profile-dialog'), options = $('avatar-options');
  if (!dialog || !options) return;
  const key = 'fitstreak.profile.v1';
  const avatars = ['orbit', 'wave', 'peak', 'leaf', 'grid', 'sun'];
  let profile = { avatar: 'orbit', name: '' };
  function normalize(value) {
    return {
      avatar: avatars.includes(value?.avatar) ? value.avatar : 'orbit',
      name: typeof value?.name === 'string' ? value.name.trim().slice(0, 24) : ''
    };
  }
  function read() {
    try { profile = normalize(JSON.parse(localStorage.getItem(key) || '{}')); } catch { /* Keep defaults. */ }
  }
  function render() {
    $('profile-avatar').setAttribute('href', '#avatar-' + profile.avatar);
    $('profile-label').textContent = profile.name || 'Profile';
  }
  function avatarOption(name) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio'; radio.name = 'avatar'; radio.value = name;
    radio.checked = name === profile.avatar;
    const face = document.createElement('span');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    svg.setAttribute('aria-hidden', 'true'); use.setAttribute('href', '#avatar-' + name);
    svg.append(use); face.append(svg);
    const text = document.createElement('span');
    text.textContent = name[0].toUpperCase() + name.slice(1);
    label.append(radio, face, text);
    return label;
  }
  const open = () => {
    options.replaceChildren(...avatars.map(avatarOption));
    $('profile-name').value = profile.name;
    $('profile-error').textContent = '';
    dialog.showModal();
  };
  $('open-profile').addEventListener('click', open);
  $('welcome-profile')?.addEventListener('click', open);
  const close = () => dialog.close();
  $('close-profile').addEventListener('click', close);
  $('cancel-profile').addEventListener('click', close);
  $('profile-form').addEventListener('submit', event => {
    event.preventDefault();
    const selected = options.querySelector('input:checked');
    const next = normalize({ avatar: selected?.value, name: $('profile-name').value });
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { $('profile-error').textContent = 'This profile could not be saved in browser storage.'; return; }
    profile = next; render(); close();
  });
  window.addEventListener('storage', event => {
    if (event.key === key && !dialog.open) { read(); render(); }
  });
  read(); render();
})();
