const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup() {
  class Element {
    constructor(href) { this.attrs = href ? { href } : {}; this.events = {}; this.open = false; }
    addEventListener(name, fn) { this.events[name] = fn; }
    setAttribute(name, value) { this.attrs[name] = value; }
    getAttribute(name) { return this.attrs[name]; }
    removeAttribute(name) { delete this.attrs[name]; }
    showModal() { this.open = true; }
    close() { this.open = false; this.events.close?.(); }
    click() { this.events.click?.(); }
    focus() { this.focused = true; }
  }
  const trigger = new Element(), menu = new Element(), close = new Element(), title = new Element();
  const links = ['#goal', '#settings', '#premium'].map(href => new Element(href));
  menu.querySelectorAll = () => links;
  const elements = { 'mobile-more': trigger, 'mobile-menu': menu, 'close-mobile-menu': close, 'page-title': title };
  const media = new Element(), window = new Element(), location = { hash: '#dashboard' };
  window.matchMedia = () => media;
  vm.runInNewContext(fs.readFileSync(__dirname + '/mobile-navigation.js', 'utf8'), {
    window, location, document: { getElementById: id => elements[id] }, requestAnimationFrame: fn => fn()
  });
  return { trigger, menu, close, title, links, media, window, location };
}

test('workspace menu opens, closes and moves focus after choosing a page', () => {
  const { trigger, menu, links, title } = setup();
  trigger.click();
  assert.equal(menu.open, true);
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  links[0].click();
  assert.equal(menu.open, false);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(title.focused, true);
});
test('current page and desktop resize are handled', () => {
  const { trigger, menu, links, media, window, location } = setup();
  location.hash = '#settings';
  window.events.hashchange();
  assert.equal(links[1].getAttribute('aria-current'), 'page');
  assert.equal(trigger.getAttribute('aria-current'), 'page');
  trigger.click();
  media.events.change({ matches: true });
  assert.equal(menu.open, false);
});
