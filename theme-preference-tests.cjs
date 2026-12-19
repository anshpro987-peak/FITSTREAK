const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(saved, blocked = false) {
  const make = () => ({ checked: false, events: {}, addEventListener(name, fn) { this.events[name] = fn; } });
  const dark = make(), light = make(), window = make(), meta = {};
  let value = saved;
  const localStorage = {
    getItem() { if (blocked) throw Error(); return value; },
    setItem(_, next) { if (blocked) throw Error(); value = next; }
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/theme-preference.js', 'utf8'), {
    window, localStorage, document: {
      getElementById: id => id === 'theme-dark' ? dark : light, querySelector: () => meta
    }
  });
  return { dark, light, window, meta, value: () => value };
}
test('restores and saves theme selection', () => {
  const { dark, light, meta, value } = setup('light');
  assert.equal(light.checked, true);
  assert.equal(meta.content, '#F2EBDD');
  dark.checked = true;
  dark.events.change();
  assert.equal(value(), 'dark');
  assert.equal(meta.content, '#111111');
  assert.equal(light.checked, false);
});
test('theme remains usable when storage is unavailable', () => {
  const { dark, light } = setup(null, true);
  assert.equal(dark.checked, true);
  light.checked = true;
  light.events.change();
  assert.equal(light.checked, true);
});
