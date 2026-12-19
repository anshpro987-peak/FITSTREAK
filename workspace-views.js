// Account and messaging presentation. Backend adapters are supplied separately.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog = $('workspace-dialog'), body = $('workspace-body'), status = $('workspace-status');
  const ports = window.fitstreakFrontendPorts;
  if (!dialog || !body || !ports) return;
  let generation = 0, screen = '', challenge = null, account = null, conversation = null;
  function node(tag, text = '', cls = '') {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function button(text, action, cls = 'secondary') {
    const el = node('button', text, cls); el.type = 'button';
    el.addEventListener('click', action); return el;
  }
  function notice(text = '') { status.textContent = text; status.hidden = !text; }
  function reset(title) {
    generation++; $('workspace-title').textContent = title; body.replaceChildren(); notice();
    return generation;
  }
  function empty(title, text) {
    const box = node('div', '', 'workspace-empty');
    box.append(node('h3', title), node('p', text)); body.append(box);
  }
  function field(form, label, type, autocomplete, value = '') {
    const wrap = node('label', label), input = node('input');
    input.type = type; input.required = true; input.autocomplete = autocomplete; input.value = value;
    wrap.append(input); form.append(wrap); return input;
  }
  function submit(form, label, enabled) {
    const el = node('button', label, 'primary'); el.type = 'submit'; el.disabled = !enabled; form.append(el); return el;
  }
  async function run(area, method, args, token, done) {
    notice('Loading…');
    const result = await ports.invoke(area, method, ...args);
    if (token !== generation || !dialog.open) return;
    if (result.state !== 'ok') {
      notice(result.state === 'unavailable' ? 'This workspace service is unavailable.' : 'The request could not be completed. Please try again.');
      return;
    }
    notice(); done(result.value);
  }
  function tabs(active) {
    const bar = node('div', '', 'workspace-tabs');
    for (const [key, label] of [['signin', 'Sign in'], ['signup', 'Create account']]) {
      const tab = button(label, () => { challenge = null; showAuth(key); });
      tab.setAttribute('aria-pressed', String(active === key)); bar.append(tab);
    }
    body.append(bar);
  }
  function showAuth(mode) {
    screen = mode;
    const token = reset(mode === 'verify' ? 'Verify email' : 'Account');
    if (mode === 'verify' && challenge) {
      body.append(node('p', 'Enter the code sent to ' + challenge.destinationLabel + '.', 'panel-context'));
      const form = node('form', '', 'workspace-form');
      const code = field(form, 'Verification code', 'text', 'one-time-code');
      submit(form, 'Verify code', ports.available('otp'));
      form.append(button('Resend code', () => run('otp', 'resend', [{ reference: challenge.reference }], token, value => {
        challenge = value; showAuth('verify'); notice('A new code was requested.');
      })), button('Back to sign in', () => showAuth('signin')));
      form.addEventListener('submit', event => {
        event.preventDefault();
        run('otp', 'verify', [{ reference: challenge.reference, code: code.value.trim() }], token, value => {
          account = value; challenge = null; showProfile();
        });
      });
      body.append(form); return;
    }
    tabs(mode);
    const ready = ports.available('auth') && ports.available('otp');
    if (!ready) empty('Account service unavailable', 'Sign-in and email verification will be available when this workspace is connected.');
    const form = node('form', '', 'workspace-form');
    const email = field(form, 'Email address', 'email', 'email'); email.disabled = !ready;
    submit(form, mode === 'signup' ? 'Request verification code' : 'Continue with email', ready);
    form.addEventListener('submit', event => {
      event.preventDefault();
      run('auth', mode === 'signup' ? 'signUp' : 'signIn', [{ email: email.value.trim() }], token, value => {
        challenge = value; showAuth('verify');
      });
    });
    body.append(form);
  }
  function showProfile() {
    screen = 'profile';
    const token = reset('Account profile');
    if (!ports.available('profile')) empty('Profile unavailable', 'The profile service is not connected.');
    else run('profile', 'get', [], token, profile => {
      const form = node('form', '', 'workspace-form');
      const name = field(form, 'Display name', 'text', 'nickname', profile.displayName || '');
      submit(form, 'Save profile', true);
      form.addEventListener('submit', event => {
        event.preventDefault();
        run('profile', 'update', [{ displayName: name.value.trim() }], token, updated => {
          name.value = updated.displayName; notice('Profile updated.');
        });
      });
      body.append(form);
    });
    body.append(button('Sign out', () => run('auth', 'signOut', [], token, () => {
      account = null; showAuth('signin'); notice('Signed out.');
    })));
  }
  function openAccount() {
    if (!ports.available('auth')) { showAuth('signin'); return; }
    const token = reset('Account'); screen = 'account';
    run('auth', 'current', [], token, value => {
      account = value; if (account) showProfile(); else showAuth('signin');
    });
  }
  function showMessages() {
    screen = 'messages'; conversation = null;
    const token = reset('Messages');
    if (!ports.available('messaging')) {
      empty('Messaging unavailable', 'Private conversations will appear when the workspace messaging service is connected.'); return;
    }
    const list = node('div', '', 'workspace-list'); body.append(list);
    function load(cursor) {
      run('messaging', 'conversations', [cursor], token, page => {
        if (!cursor && !page.items.length) empty('No conversations yet', 'Start a conversation when you are ready.');
        for (const item of page.items) list.append(button(item.title, () => showConversation(item)));
        if (page.nextCursor) list.append(button('More conversations', () => load(page.nextCursor)));
      });
    }
    load();
    const form = node('form', '', 'workspace-form');
    const recipient = field(form, 'Recipient', 'text', 'off'); submit(form, 'Start conversation', true);
    form.addEventListener('submit', event => {
      event.preventDefault();
      run('messaging', 'start', [{ recipient: recipient.value.trim() }], token, showConversation);
    });
    body.append(form);
  }
  function showConversation(item) {
    screen = 'conversation'; conversation = item;
    const token = reset(item.title || 'Conversation');
    body.append(button('All conversations', showMessages));
    const list = node('div', '', 'workspace-list'); list.setAttribute('role', 'log'); body.append(list);
    function add(message) { list.append(node('p', (message.isMine ? 'You · ' : '') + message.text, 'workspace-message')); }
    function load(cursor) {
      run('messaging', 'messages', [item.id, cursor], token, page => {
        if (!cursor && !page.items.length) list.append(node('p', 'No messages yet.', 'panel-context'));
        page.items.forEach(add);
        if (page.nextCursor) list.append(button('More messages', () => load(page.nextCursor)));
      });
    }
    load();
    const form = node('form', '', 'workspace-form');
    const text = field(form, 'Message', 'text', 'off'); submit(form, 'Send message', true);
    form.addEventListener('submit', event => {
      event.preventDefault();
      run('messaging', 'send', [{ conversationId: item.id, text: text.value.trim() }], token, message => {
        add(message); text.value = ''; notice('Message sent.');
      });
    });
    body.append(form);
  }
  document.querySelectorAll('[data-workspace-open]').forEach(trigger => trigger.addEventListener('click', () => {
    const menu = $('mobile-menu'); if (menu?.open) menu.close();
    if (!dialog.open) dialog.showModal();
    if (trigger.dataset.workspaceOpen === 'messages') showMessages(); else openAccount();
  }));
  $('workspace-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { generation++; challenge = null; screen = ''; });
  window.addEventListener('fitstreak:frontend-ports', () => {
    if (!dialog.open) return;
    if (screen === 'messages' || screen === 'conversation') showMessages(); else openAccount();
  });
})();
